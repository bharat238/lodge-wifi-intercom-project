import { APP_NAME } from '@lodgelink/shared';

/** Minimal dashboard shell displaying the application name. */
export function App() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F5F6F4] text-[#17202A]">
      <h1 className="text-2xl font-semibold tracking-tight">{APP_NAME} Dashboard</h1>
    </main>
  );
}
