import { useState } from "react";
import { useNavigate } from "react-router";
import { Loader2, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { api, getApiError } from "@/lib/api";

export function ProfilePage() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState(user?.username || "");
  const [experienceYears, setExperienceYears] = useState(String(user?.experienceYears ?? 0));
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.patch("/api/v1/auth/me", {
        username: username.trim(),
        experienceYears: Number(experienceYears),
      });
      setUser(res.data.user);
      toast.success("Profile updated");
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setSaving(false);
    }
  }

  async function deleteAccount() {
    if (!window.confirm("Delete your account and all interview history permanently?")) return;
    try {
      await api.delete("/api/v1/auth/me");
      setUser(null);
      navigate("/login");
    } catch (err) {
      toast.error(getApiError(err));
    }
  }

  return (
    <AppShell>
      <div className="max-w-xl space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#F4F5FA]">Profile & Settings</h1>
          <p className="mt-1 text-sm text-[#9298A8]">{user?.email}</p>
        </div>

        <form onSubmit={save} className="space-y-4 rounded-2xl border border-[#272B38] bg-[#101218] p-6">
          <div className="space-y-1.5">
            <Label htmlFor="p-username" className="text-xs text-[#9298A8]">
              Username
            </Label>
            <Input
              id="p-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="p-exp" className="text-xs text-[#9298A8]">
              Professional experience (years)
            </Label>
            <Input
              id="p-exp"
              type="number"
              step="0.1"
              min="0"
              max="60"
              value={experienceYears}
              onChange={(e) => setExperienceYears(e.target.value)}
              className="border-[#272B38] bg-[#171A23] font-mono text-[#F4F5FA]"
            />
          </div>

          <Button
            type="submit"
            disabled={saving}
            className="gap-2 bg-[#8B7CFF] text-[#08090D] hover:bg-[#9D90FF]"
          >
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            Save changes
          </Button>
        </form>

        <div className="rounded-2xl border border-[#FF647C]/30 bg-[#FF647C]/5 p-6">
          <h2 className="text-sm font-semibold text-[#FF647C]">Danger Zone</h2>
          <p className="mt-1 text-xs text-[#9298A8]">
            Deleting your account permanently removes all sessions, uploaded resumes, and interview history.
          </p>
          <Button
            variant="destructive"
            onClick={() => void deleteAccount()}
            className="mt-4 gap-2"
          >
            <Trash2 className="size-4" />
            Delete account
          </Button>
        </div>
      </div>
    </AppShell>
  );
}
