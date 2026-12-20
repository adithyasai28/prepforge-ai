import { Router } from "express";
import multer from "multer";
import { requireAuth } from "../auth/middleware";
import { prisma } from "../db";
import { extractPdfText, parseResumeEvidence } from "../resumes/parser";

export const resumesRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB max PDF
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === "application/pdf" || file.originalname.toLowerCase().endsWith(".pdf")) {
      cb(null, true);
    } else {
      cb(new Error("Only PDF files are supported"));
    }
  },
});

resumesRouter.use(requireAuth);

resumesRouter.post("/upload", upload.single("resume"), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "Please attach a PDF file under field 'resume'" });
    return;
  }

  try {
    const rawText = await extractPdfText(req.file.buffer);
    if (!rawText || rawText.length < 30) {
      res.status(400).json({ error: "Could not extract readable text from this PDF." });
      return;
    }

    const parsedJson = parseResumeEvidence(rawText);
    const resume = await prisma.resume.create({
      data: {
        userId: req.user!.id,
        fileName: req.file.originalname.slice(0, 120),
        rawText: rawText.slice(0, 40000),
        parsedJson: parsedJson as any,
      },
      select: {
        id: true,
        fileName: true,
        parsedJson: true,
        createdAt: true,
      },
    });

    res.status(201).json({ resume });
  } catch (err) {
    console.error("Resume upload/parse error:", err);
    res.status(500).json({ error: "Failed to parse uploaded PDF resume" });
  }
});

resumesRouter.get("/", async (req, res) => {
  const resumes = await prisma.resume.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      fileName: true,
      parsedJson: true,
      createdAt: true,
    },
  });
  res.json({ resumes });
});

resumesRouter.get("/:id", async (req, res) => {
  const resume = await prisma.resume.findFirst({
    where: { id: req.params.id, userId: req.user!.id },
    select: {
      id: true,
      fileName: true,
      parsedJson: true,
      createdAt: true,
    },
  });
  if (!resume) {
    res.status(404).json({ error: "Resume not found" });
    return;
  }
  res.json({ resume });
});

resumesRouter.delete("/:id", async (req, res) => {
  const result = await prisma.resume.deleteMany({
    where: { id: req.params.id, userId: req.user!.id },
  });
  if (result.count === 0) {
    res.status(404).json({ error: "Resume not found" });
    return;
  }
  res.json({ ok: true });
});
