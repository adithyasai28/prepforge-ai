import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowRight, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { getApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [experienceYears, setExperienceYears] = useState("1.5");
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }

    setSubmitting(true);
    try {
      await register({
        username: username.trim(),
        email: email.trim(),
        password,
        confirmPassword,
        experienceYears: Number(experienceYears),
      });
      toast.success("Account created!");
      navigate("/");
    } catch (err) {
      toast.error(getApiError(err, "Registration failed"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#08090D] px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-[#272B38] bg-[#101218] p-8 shadow-2xl">
        <div className="mb-7 flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-[#8B7CFF]/15 text-[#8B7CFF] ring-1 ring-[#8B7CFF]/30">
            <Sparkles className="size-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#F4F5FA]">Create account</h1>
            <p className="text-xs text-[#9298A8]">Prepare for real technical &amp; behavioural interviews</p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="username" className="text-xs text-[#9298A8]">
              Username
            </Label>
            <Input
              id="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="adithya_dev"
              className="border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-xs text-[#9298A8]">
              Email
            </Label>
            <Input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="experienceYears" className="text-xs text-[#9298A8]">
              Professional experience (years, decimals allowed)
            </Label>
            <Input
              id="experienceYears"
              type="number"
              step="0.1"
              min="0"
              max="60"
              required
              value={experienceYears}
              onChange={(e) => setExperienceYears(e.target.value)}
              placeholder="1.5"
              className="border-[#272B38] bg-[#171A23] font-mono text-[#F4F5FA]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="password" className="text-xs text-[#9298A8]">
                Password
              </Label>
              <Input
                id="password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="8+ chars, letter & number"
                className="border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirmPassword" className="text-xs text-[#9298A8]">
                Confirm password
              </Label>
              <Input
                id="confirmPassword"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat password"
                className="border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
              />
            </div>
          </div>

          <Button
            type="submit"
            disabled={submitting}
            className="mt-2 w-full gap-2 bg-[#8B7CFF] font-medium text-[#08090D] hover:bg-[#9D90FF]"
          >
            {submitting ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
            Create account
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-[#9298A8]">
          Already have an account?{" "}
          <Link to="/login" className="font-medium text-[#43D9E8] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
