import { Suspense } from "react";
import { AuthForm } from "@/components/auth-form";
import { config } from "@/lib/config";

export const metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <Suspense>
      <AuthForm mode="signin" guestEnabled={config().demo.guestEnabled} />
    </Suspense>
  );
}
