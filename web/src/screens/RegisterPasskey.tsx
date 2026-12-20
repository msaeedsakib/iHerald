export type RegisterPasskeyProps = {
  token: string;
};

export default function RegisterPasskey({ token: _token }: RegisterPasskeyProps) {
  return (
    <main className="min-h-screen bg-bg p-8 text-ink">
      <div className="mx-auto max-w-md rounded-xl border border-rule bg-panel p-6">
        <h1 className="text-xl font-semibold">Register a passkey</h1>
        <p className="mt-2 text-sm text-muted">iHerald</p>
      </div>
    </main>
  );
}
