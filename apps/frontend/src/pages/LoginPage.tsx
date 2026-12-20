import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowRight, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { getApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate("/");
    } catch (err) {
      toast.error(getApiError(err, "Invalid email or password"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#08090D] px-4">
      <div className="w-full max-w-md rounded-2xl border border-[#272B38] bg-[#101218] p-8 shadow-2xl">
        <div className="mb-8 flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-[#8B7CFF]/15 text-[#8B7CFF] ring-1 ring-[#8B7CFF]/30">
            <Sparkles className="size-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#F4F5FA]">PrepForge AI</h1>
            <p className="text-xs text-[#9298A8]">Sign in to your interview studio</p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-xs text-[#9298A8]">
              Email
            </Label>
            <Input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="border-[#272B38] bg-[#171A23] text-[#F4F5FA] placeholder:text-[#9298A8]/50"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password" className="text-xs text-[#9298A8]">
              Password
            </Label>
            <Input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="border-[#272B38] bg-[#171A23] text-[#F4F5FA] placeholder:text-[#9298A8]/50"
            />
          </div>

          <Button
            type="submit"
            disabled={submitting}
            className="mt-2 w-full gap-2 bg-[#8B7CFF] font-medium text-[#08090D] hover:bg-[#9D90FF]"
          >
            {submitting ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
            Sign in
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-[#9298A8]">
          New to PrepForge?{" "}
          <Link to="/register" className="font-medium text-[#43D9E8] hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
