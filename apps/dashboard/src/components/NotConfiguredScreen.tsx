import type { RequiredFirebaseEnvKey } from '../firebase/config';
import { BrandHeader } from './DesignSystem';

export interface NotConfiguredScreenProps {
  missingEnvKeys: RequiredFirebaseEnvKey[];
}

export function NotConfiguredScreen({ missingEnvKeys }: NotConfiguredScreenProps) {
  return (
    <div className="min-h-screen bg-background px-5 py-12 text-ink md:px-8 lg:py-20">
      <main className="ll-card mx-auto max-w-2xl p-6 sm:p-8">
        <BrandHeader title="LodgeLink" subtitle="Reception dashboard" />
        <p className="ll-eyebrow mt-6 text-accent">Setup required</p>
        <h1 className="ll-headline mt-1 text-ink">Firebase is not configured</h1>
        <p className="mt-3 text-[14px] leading-[20px] text-muted">
          This dashboard connects directly to your Firebase Spark project using Vite environment
          variables. Add the missing values below to your local{' '}
          <code className="rounded-[6px] bg-surface-variant px-1.5 py-0.5 font-mono text-[12px] text-ink">
            .env.local
          </code>{' '}
          file and restart the app.
        </p>

        <section className="mt-6 border-t border-border pt-6" aria-labelledby="missing-vars">
          <h2 id="missing-vars" className="text-[14px] leading-[20px] font-semibold text-ink">
            Missing required variables
          </h2>
          <ul className="mt-3 divide-y divide-border rounded-[12px] border border-border bg-surface-variant">
            {missingEnvKeys.map((key) => (
              <li key={key} className="px-4 py-2.5 font-mono text-[13px] text-ink">
                {key}
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-6 border-t border-border pt-6" aria-labelledby="setup-steps">
          <h2 id="setup-steps" className="text-[14px] leading-[20px] font-semibold text-ink">
            Setup steps
          </h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-[14px] leading-[20px] text-ink">
            <li>
              Copy{' '}
              <code className="rounded-[6px] bg-surface-variant px-1.5 py-0.5 font-mono text-[12px] text-ink">
                .env.example
              </code>{' '}
              to{' '}
              <code className="rounded-[6px] bg-surface-variant px-1.5 py-0.5 font-mono text-[12px] text-ink">
                .env.local
              </code>
              .
            </li>
            <li>
              In the Firebase Console (Project Settings &rarr; General &rarr; Your apps &rarr; Web
              app), copy each value into the matching variable.
            </li>
            <li>
              Enable Authentication (Email/Password for staff and Anonymous for guests) and create
              Cloud Firestore on the Spark plan.
            </li>
            <li>
              Add your staff user in Authentication and create a matching{' '}
              <code className="rounded-[6px] bg-surface-variant px-1.5 py-0.5 font-mono text-[12px] text-ink">
                staff/&#123;uid&#125;
              </code>{' '}
              document in Firestore with{' '}
              <code className="rounded-[6px] bg-surface-variant px-1.5 py-0.5 font-mono text-[12px] text-ink">
                displayName
              </code>
              ,{' '}
              <code className="rounded-[6px] bg-surface-variant px-1.5 py-0.5 font-mono text-[12px] text-ink">
                role
              </code>
              , and{' '}
              <code className="rounded-[6px] bg-surface-variant px-1.5 py-0.5 font-mono text-[12px] text-ink">
                active: true
              </code>
              .
            </li>
            <li>
              Optionally set{' '}
              <code className="rounded-[6px] bg-surface-variant px-1.5 py-0.5 font-mono text-[12px] text-ink">
                VITE_APK_URL
              </code>{' '}
              and TURN server credentials (
              <code className="rounded-[6px] bg-surface-variant px-1.5 py-0.5 font-mono text-[12px] text-ink">
                VITE_TURN_URL
              </code>
              ,{' '}
              <code className="rounded-[6px] bg-surface-variant px-1.5 py-0.5 font-mono text-[12px] text-ink">
                VITE_TURN_USERNAME
              </code>
              ,{' '}
              <code className="rounded-[6px] bg-surface-variant px-1.5 py-0.5 font-mono text-[12px] text-ink">
                VITE_TURN_CREDENTIAL
              </code>
              ).
            </li>
          </ol>
        </section>

        <p className="mt-6 border-t border-border pt-4 text-[13px] leading-[18px] text-muted">
          See <code className="font-mono">README.md</code> for build, test, and Firebase Hosting
          deployment commands.
        </p>
      </main>
    </div>
  );
}
