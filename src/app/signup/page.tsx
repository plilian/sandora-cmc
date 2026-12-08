import { Suspense } from "react";
import { AuthForm } from "@/components/auth-form";
import { config } from "@/lib/config";

export const metadata = { title: "Get started" };

export default function SignUpPage() {
  return (
    <Suspense>
      <AuthForm mode="signup" guestEnabled={config().demo.guestEnabled} />
    </Suspense>
  );
}
