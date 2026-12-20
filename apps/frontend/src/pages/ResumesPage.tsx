import { useEffect, useState } from "react";
import { AlertTriangle, FileText, Loader2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { api, getApiError } from "@/lib/api";

interface ResumeRow {
  id: string;
  fileName: string;
  createdAt: string;
  parsedJson: {
    skills?: string[];
    languages?: string[];
    frameworks?: string[];
    weakStatements?: string[];
    summary?: string;
  };
}

export function ResumesPage() {
  const [resumes, setResumes] = useState<ResumeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  async function load() {
    try {
      const res = await api.get("/api/v1/resumes");
      setResumes(res.data.resumes || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append("resume", file);
    setUploading(true);
    try {
      await api.post("/api/v1/resumes/upload", formData);
      toast.success(`Uploaded & analyzed ${file.name}`);
      await load();
    } catch (err) {
      toast.error(getApiError(err, "Failed to upload resume PDF"));
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function remove(id: string) {
    try {
      await api.delete(`/api/v1/resumes/${id}`);
      setResumes((prev) => prev.filter((r) => r.id !== id));
      toast.success("Resume deleted");
    } catch (err) {
      toast.error(getApiError(err));
    }
  }

  return (
    <AppShell>
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold text-[#F4F5FA]">Resumes</h1>
          <p className="mt-1 text-sm text-[#9298A8]">
            Upload your PDF resume for evidence-grounded interviews.
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#8B7CFF] px-4 py-2 text-sm font-medium text-[#08090D] hover:bg-[#9D90FF]">
          {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
          {uploading ? "Analyzing PDF…" : "Upload PDF"}
          <input
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={(e) => void handleFileChange(e)}
            disabled={uploading}
          />
        </label>
      </div>

      {loading ? (
        <div className="flex justify-center py-20 text-[#9298A8]">
          <Loader2 className="size-6 animate-spin" />
        </div>
      ) : resumes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#272B38] bg-[#101218] py-16 text-center text-sm text-[#9298A8]">
          No PDF resumes uploaded yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {resumes.map((r) => (
            <div
              key={r.id}
              className="rounded-2xl border border-[#272B38] bg-[#101218] p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-lg bg-[#F5B85C]/10 text-[#F5B85C]">
                    <FileText className="size-4" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#F4F5FA]">{r.fileName}</p>
                    <p className="text-[11px] text-[#9298A8]">
                      {new Date(r.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => void remove(r.id)}
                  className="text-[#9298A8] hover:text-[#FF647C]"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>

              {r.parsedJson.skills && r.parsedJson.skills.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {r.parsedJson.skills.slice(0, 12).map((s) => (
                    <span
                      key={s}
                      className="rounded-md border border-[#272B38] bg-[#171A23] px-2 py-0.5 font-mono text-[10px] text-[#43D9E8]"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              )}

              {r.parsedJson.weakStatements && r.parsedJson.weakStatements.length > 0 && (
                <div className="mt-4 rounded-lg border border-[#F5B85C]/25 bg-[#F5B85C]/5 p-3">
                  <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[#F5B85C]">
                    <AlertTriangle className="size-3.5" />
                    Vague claims flagged for deep-dive
                  </p>
                  <ul className="space-y-1 text-[11px] text-[#9298A8]">
                    {r.parsedJson.weakStatements.slice(0, 3).map((w) => (
                      <li key={w}>• “{w}”</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}
