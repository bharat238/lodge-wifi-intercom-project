import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  APK_INSTALL_STEPS,
  ApkDownloadInfoResponseSchema,
  ApkReleaseIdParamSchema,
  ApkReleaseResponseSchema,
  ApkUploadFieldsSchema,
  ListApkReleasesResponseSchema,
} from '@lodgelink/shared';
import { requireStaffRole, type StaffRouteGuards } from '../auth/routes.js';
import type { ApkReleaseRecord, ApkRepository } from './repository.js';

const MAX_APK_BYTES = 120 * 1024 * 1024;
const MAX_LISTED_RELEASES = 100;

export interface ApkRouteDependencies extends StaffRouteGuards {
  repository: ApkRepository;
  storageDir: string;
  lodgeCaCertPath?: string;
  now?: () => number;
}

export function registerApkRoutes(app: FastifyInstance, dependencies: ApkRouteDependencies): void {
  const { repository, authenticate, requireCsrf, storageDir, lodgeCaCertPath } = dependencies;
  const now = dependencies.now ?? Date.now;
  const adminReader = [authenticate, requireStaffRole('admin')];
  const adminMutator = [authenticate, requireCsrf, requireStaffRole('admin')];

  void app.register(multipart, {
    limits: { fileSize: MAX_APK_BYTES, files: 1, fields: 8, fieldSize: 1024, parts: 12 },
  });

  app.get('/api/apk', { preHandler: adminReader }, async () => {
    const releases = await repository.listReleases(MAX_LISTED_RELEASES);
    return ListApkReleasesResponseSchema.parse({ releases: releases.map(toReleaseView) });
  });

  app.post('/api/apk', { preHandler: adminMutator }, async (request, reply) => {
    const actor = request.staffAuth?.staff;
    if (!actor) {
      sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session required');
      return;
    }
    if (!request.isMultipart()) {
      sendError(reply, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected a multipart/form-data upload');
      return;
    }

    await mkdir(storageDir, { recursive: true });
    const tempPath = join(storageDir, `.upload-${randomUUID()}.tmp`);
    const fields: Record<string, string> = {};
    let stored: { sha256: string; sizeBytes: number } | null = null;
    let truncated = false;

    try {
      for await (const part of request.parts()) {
        if (part.type !== 'file') {
          if (part.fieldname === 'versionName' || part.fieldname === 'versionCode') {
            fields[part.fieldname] = String(part.value);
          }
          continue;
        }
        if (part.fieldname !== 'file' || !part.filename.toLowerCase().endsWith('.apk')) {
          await part.toBuffer();
          await rm(tempPath, { force: true });
          sendError(
            reply,
            422,
            'VALIDATION_ERROR',
            'A single .apk file part named "file" is required',
          );
          return;
        }
        stored = await writeStreamToFile(part.file, tempPath);
        truncated = part.file.truncated === true;
      }
    } catch (error) {
      await rm(tempPath, { force: true });
      if (isFileTooLarge(error)) {
        sendError(reply, 413, 'FILE_TOO_LARGE', 'The APK exceeds the 120 MB upload limit');
        return;
      }
      throw error;
    }

    if (truncated) {
      await rm(tempPath, { force: true });
      sendError(reply, 413, 'FILE_TOO_LARGE', 'The APK exceeds the 120 MB upload limit');
      return;
    }
    if (!stored) {
      await rm(tempPath, { force: true });
      sendError(reply, 422, 'VALIDATION_ERROR', 'A single .apk file part named "file" is required');
      return;
    }

    const parsedFields = ApkUploadFieldsSchema.safeParse(fields);
    if (!parsedFields.success) {
      await rm(tempPath, { force: true });
      sendError(reply, 422, 'VALIDATION_ERROR', 'versionName and versionCode are required');
      return;
    }
    const { versionName, versionCode } = parsedFields.data;

    const finalPath = join(storageDir, apkFileName(versionCode));
    await rm(finalPath, { force: true });
    await rename(tempPath, finalPath);

    try {
      const result = await repository.createRelease({
        versionName,
        versionCode,
        filePath: finalPath,
        sha256: stored.sha256,
        sizeBytes: stored.sizeBytes,
        uploadedBy: actor.id,
        now: new Date(now()),
      });
      if (result.status === 'duplicate') {
        await rm(finalPath, { force: true });
        sendError(
          reply,
          409,
          'DUPLICATE_VERSION',
          `Version code ${versionCode} is already uploaded`,
        );
        return;
      }
      reply.code(201);
      return ApkReleaseResponseSchema.parse({ release: toReleaseView(result.release) });
    } catch (error) {
      await rm(finalPath, { force: true });
      throw error;
    }
  });

  app.post('/api/apk/:id/make-current', { preHandler: adminMutator }, async (request, reply) => {
    const actor = request.staffAuth?.staff;
    if (!actor) {
      sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session required');
      return;
    }
    const parsedParams = ApkReleaseIdParamSchema.safeParse(request.params);
    if (!parsedParams.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid APK release identifier');
      return;
    }
    const release = await repository.makeCurrent(parsedParams.data.id, actor.id, new Date(now()));
    if (!release) {
      sendError(reply, 404, 'NOT_FOUND', 'APK release was not found');
      return;
    }
    return ApkReleaseResponseSchema.parse({ release: toReleaseView(release) });
  });

  for (const prefix of DOWNLOAD_PATH_PREFIXES) {
    registerDownloadRoutes(app, prefix, { repository, lodgeCaCertPath });
  }
}

/** The download page and WhatsApp link use /download; the dashboard uses /api/download. */
const DOWNLOAD_PATH_PREFIXES = ['/api/download', '/download'] as const;

interface DownloadRouteDependencies {
  repository: ApkRepository;
  lodgeCaCertPath?: string;
}

function registerDownloadRoutes(
  app: FastifyInstance,
  prefix: string,
  { repository, lodgeCaCertPath }: DownloadRouteDependencies,
): void {
  app.get(`${prefix}/info`, async () => {
    const release = await repository.getCurrentRelease();
    return ApkDownloadInfoResponseSchema.parse({
      release: release
        ? {
            versionName: release.versionName,
            versionCode: release.versionCode,
            fileName: basename(release.filePath),
            sha256: release.sha256,
            sizeBytes: release.sizeBytes,
            publishedAt: release.createdAt.toISOString(),
          }
        : null,
      downloadUrl: `${prefix}/latest.apk`,
      caUrl: `${prefix}/lodge-ca.crt`,
      installSteps: [...APK_INSTALL_STEPS],
    });
  });

  app.get(`${prefix}/latest.apk`, async (request, reply) => {
    const release = await repository.getCurrentRelease();
    if (!release) {
      sendError(reply, 404, 'NO_RELEASE', 'No APK release has been published yet');
      return;
    }
    const actualSha256 = await hashFile(release.filePath);
    if (actualSha256 !== release.sha256) {
      request.log.error(
        { releaseId: release.id },
        'Refusing to serve an APK whose file hash does not match the database',
      );
      sendError(
        reply,
        503,
        'SERVICE_UNAVAILABLE',
        'The published APK file is missing or does not match its recorded hash',
      );
      return;
    }
    reply
      .header('content-type', 'application/vnd.android.package-archive')
      .header('content-length', String(release.sizeBytes))
      .header('cache-control', 'no-cache')
      .header('x-content-sha256', release.sha256)
      .header('content-disposition', `attachment; filename="${basename(release.filePath)}"`);
    return reply.send(createReadStream(release.filePath));
  });

  app.get(`${prefix}/lodge-ca.crt`, async (_request, reply) => {
    const pem = lodgeCaCertPath ? await readTextFile(lodgeCaCertPath) : null;
    if (!pem) {
      sendError(reply, 404, 'NO_CA', 'No lodge CA certificate is configured on this server');
      return;
    }
    reply
      .header('content-type', 'application/x-x509-ca-cert')
      .header('content-disposition', 'attachment; filename="lodge-ca.crt"');
    return reply.send(pem);
  });
}

function apkFileName(versionCode: number): string {
  return `lodgelink-${versionCode}.apk`;
}

function toReleaseView(release: ApkReleaseRecord) {
  return {
    id: release.id,
    versionName: release.versionName,
    versionCode: release.versionCode,
    fileName: basename(release.filePath),
    sha256: release.sha256,
    sizeBytes: release.sizeBytes,
    isCurrent: release.isCurrent,
    uploadedBy: release.uploadedBy,
    createdAt: release.createdAt.toISOString(),
  };
}

async function writeStreamToFile(
  source: Readable,
  targetPath: string,
): Promise<{ sha256: string; sizeBytes: number }> {
  const hash = createHash('sha256');
  let sizeBytes = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      sizeBytes += chunk.length;
      callback(null, chunk);
    },
  });
  await pipeline(source, meter, createWriteStream(targetPath, { flags: 'w' }));
  return { sha256: hash.digest('hex'), sizeBytes };
}

async function hashFile(filePath: string): Promise<string | null> {
  try {
    const hash = createHash('sha256');
    await pipeline(createReadStream(filePath), hash);
    return hash.digest('hex');
  } catch {
    return null;
  }
}

async function readTextFile(filePath: string): Promise<string | null> {
  try {
    const contents = await readFile(filePath, 'utf8');
    return contents.trim().length > 0 ? contents : null;
  } catch {
    return null;
  }
}

function isFileTooLarge(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const record = error as { code?: unknown };
  return record.code === 'FST_REQ_FILE_TOO_LARGE';
}

function sendError(reply: FastifyReply, statusCode: number, code: string, message: string): void {
  reply.code(statusCode).send({ error: { code, message } });
}
