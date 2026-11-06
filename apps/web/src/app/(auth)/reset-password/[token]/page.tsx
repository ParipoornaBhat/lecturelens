import { Suspense } from "react";
import { ResetForm } from "./reset-form";

export default function ResetPasswordPage({ params }: PageProps<"/reset-password/[token]">) {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">Signing in again will be required on all devices.</p>
      <Suspense>
        <TokenForm params={params} />
      </Suspense>
    </div>
  );
}

async function TokenForm({ params }: { params: PageProps<"/reset-password/[token]">["params"] }) {
  const { token } = await params;
  return <ResetForm token={token} />;
}
