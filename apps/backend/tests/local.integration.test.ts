import { expect, test } from "bun:test";
import express from "express";
import { prisma } from "../db";
import { createSession } from "../auth/service";
import { intelligenceRouter } from "../routes/intelligence";
import { BackgroundJobQueue, jobQueue } from "../infra/jobQueue";
import { runIdempotent } from "../infra/idempotency";
import { initializeIntelligenceEngine, enqueueInterviewIntelligence } from "../intelligence/service";
import { selectDsaQuestionsForInterview } from "../agents/dsaSelector";

const url = new URL(process.env.DATABASE_URL || "postgres://localhost/");
const enabled = process.env.LOCAL_INTEGRATION === "1" &&
  ["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname === "/prepforge_test";
const integration = enabled ? test : test.skip;

async function until(condition: () => Promise<boolean>) {
  for (let i = 0; i < 180; i++) {
    if (await condition()) return;
    await Bun.sleep(40);
  }
  throw new Error("Worker did not finish");
}

integration("competing workers claim once and recover only expired jobs", async () => {
  const queues = [new BackgroundJobQueue(), new BackgroundJobQueue()];
  let runs = 0;
  const type = crypto.randomUUID();
  for (const queue of queues) queue.registerHandler(type, async () => {
    runs++;
    await Bun.sleep(100);
    return { ok: true };
  });
  try {
    const jobs = await Promise.all(queues.map(q => q.enqueue({ type, payload: {}, idempotencyKey: type })));
    expect(jobs[0]!.id).toBe(jobs[1]!.id);
    await prisma.backgroundJob.create({ data: { type, payload: {}, status: "RUNNING",
      idempotencyKey: type + "stale", updatedAt: new Date(0) } });
    await prisma.backgroundJob.create({ data: { type, payload: {}, status: "RUNNING",
      idempotencyKey: type + "live", leaseToken: "live" } });
    await Promise.all(queues.map(q => q.start()));
    await until(async () => (await prisma.backgroundJob.count({ where: { type, status: "COMPLETED" } })) === 2);
    expect(runs).toBe(2);
    expect(await prisma.backgroundJob.count({ where: { type, status: "RUNNING" } })).toBe(1);
  } finally {
    await Promise.all(queues.map(q => q.stop()));
    await prisma.backgroundJob.deleteMany({ where: { type } });
  }
});

integration("real sessions, redaction, atomic replay, evidence and cache revision", async () => {
  const id = crypto.randomUUID();
  const previous = process.env.ADMIN_USER_ID;
  delete process.env.ADMIN_USER_ID;
  await prisma.user.create({ data: { id, username: id, email: id+"@example.test", passwordHash: "unused" } });
  const { token } = await createSession(id);
  const app = express();
  app.use(intelligenceRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address() as { port: number };
  const api = (path: string, signed = true) => fetch("http://127.0.0.1:"+address.port+path, {
    method: path.endsWith("retry") ? "POST" : "GET",
    headers: signed ? { Authorization: "Bearer " + token } : {},
  });
  try {
    expect((await api("/infra", false)).status).toBe(401);
    expect((await api("/infra")).status).toBe(403);
    expect((await api("/jobs/missing/retry")).status).toBe(403);
    expect(await (await api("/overview")).json()).not.toHaveProperty("infra");
    process.env.ADMIN_USER_ID = id;
    expect((await api("/infra")).status).toBe(200);
    expect((await api("/jobs/missing/retry")).status).toBe(404);
    expect(await (await api("/overview")).json()).toHaveProperty("cacheHit", true);
    let runs = 0;
    const replay = () => runIdempotent(id, id, "test", async () => ++runs);
    await Promise.all([replay(), replay()]);
    expect(runs).toBe(1);
    expect(await (await api("/overview")).json()).toHaveProperty("cacheHit", false);

    const qs = await selectDsaQuestionsForInterview(["Arrays","Sliding Window"], "BEGINNER", true);
    expect(new Set(qs.map(q => q.topic)).size).toBe(2);
    expect(qs.every(q => q.contract)).toBe(true);
    await prisma.interview.create({ data: {
      id, userId: id, category: "DSA", status: "Done", overallScore: 7,
      evaluation: { answerScores: [{ turn: 1, score: 3, comment: "Missed duplicates" }] },
      conversations: { create: Array.from({ length: 6 }, (_, i) => ({
        type: i % 2 ? "User" as const : "Assistant" as const,
        action: i === 3 ? "HINT" as const : "ANSWER" as const,
        message: String(i), createdAt: new Date(1000 * i),
      })) },
    } });
    await prisma.$transaction(tx => enqueueInterviewIntelligence(tx,
      { userId: id, interviewId: id, category: "DSA", overallScore: 7 }));
    await initializeIntelligenceEngine();
    await until(async () => !!await prisma.backgroundJob.findFirst({
      where: { idempotencyKey: "job:intelligence:"+id, status: "COMPLETED" },
    }));
    const rows = await prisma.skillEvidence.findMany({ where: { userId: id }, orderBy: { answer: "asc" } });
    expect(rows.map(row => row.score)).toEqual([3, null]);
    const {encoderAvailable}=await import("../intelligence/neural");
    if(await encoderAvailable()){
      const vectors=await prisma.$queryRaw<{dim:number}[]>`SELECT vector_dims("neuralVector") AS dim FROM "SkillEvidence" WHERE "userId"=${id}`;
      expect(vectors.map(r=>r.dim)).toEqual([384,384]);
    }
    expect((await api("/progress",false)).status).toBe(401);
    const requests=await Promise.all([api("/progress"),api("/progress")]);
    for(const response of requests){
      const data=await response.json() as {skills:{total:number;independent:number;scores:number[]}[]};
      expect(data.skills[0]).toMatchObject({total:2,independent:1,scores:[3]});
    }
    const {progress}=await import("../intelligence/memory");
    expect(await progress(crypto.randomUUID())).toEqual([]);
    const memory=await prisma.practiceAttempt.findMany({where:{interviewId:id},orderBy:{createdAt:"asc"}});
    expect(memory.map(a=>a.kind)).toEqual(["independent","hinted"]);
    expect(memory[1]?.hints).toBe(1);
    expect(await prisma.candidateSkillProfile.count({ where: { userId: id } })).toBe(1);
  } finally {
    server.close();
    await jobQueue.stop();
    if (previous === undefined) delete process.env.ADMIN_USER_ID;
    else process.env.ADMIN_USER_ID = previous;
    await prisma.user.delete({ where: { id } });
    await prisma.backgroundJob.deleteMany({ where: { idempotencyKey: { endsWith: id } } });
    await prisma.domainEvent.deleteMany({ where: { idempotencyKey: { endsWith: id } } });
    await prisma.idempotencyRecord.deleteMany({ where: { key: { endsWith: id } } });
  }
});

integration("JavaScript submission survives reload and determines the final code score", async () => {
  const { handleInterviewTurn, completeAndEvaluateInterview } = await import("../agents/orchestrator");
  const id = crypto.randomUUID();
  const previous = { QWEN_PROVIDER: process.env.QWEN_PROVIDER, QWEN_MLX_URL: process.env.QWEN_MLX_URL };
  const mock = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch: () => Response.json({ choices: [{ message: {
      content: JSON.stringify({ feedback: "Good", dimensionScores: { code_correctness: { score: 2 } } }),
    } }] }),
  });
  process.env.QWEN_PROVIDER = "mlx";
  process.env.QWEN_MLX_URL = mock.url.origin;
  try {
    await prisma.user.create({ data: { id, username: id, email: id+"@example.test", passwordHash: "unused" } });
    await prisma.interview.create({ data: {
      id, userId: id, category: "DSA", status: "InProgress",
      config: { language: "JavaScript", dsaStage: "CODE", dsaQuestions: [
        { id: "dsa_0062", title: "Largest", contract: "solve(nums)" },
        { id: "dsa_0072", title: "Ones", contract: "solve(nums)" },
      ] },
      conversations: { create: { type: "Assistant", message: "Write your code" } },
    } });
    const turn = await handleInterviewTurn({
      interviewId: id, ownerUserId: id, action: "ANSWER", code: "const solve = nums => Math.max(...nums)",
    });
    expect(turn.tests?.passed).toBe(4);
    const result = await completeAndEvaluateInterview(id, id);
    expect(result.evaluation?.dimensions.find(d => d.key === "code_correctness")?.score).toBe(5);
    expect(await prisma.backgroundJob.count({ where: { idempotencyKey: "job:intelligence:"+id } })).toBe(1);
  } finally {
    mock.stop(true);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.user.delete({ where: { id } });
    await prisma.backgroundJob.deleteMany({ where: { idempotencyKey: "job:intelligence:"+id } });
  }
});

integration("HLD follow-ups survive retries and model failures without orphaned answers", async () => {
  const {handleInterviewTurn, completeAndEvaluateInterview} = await import("../agents/orchestrator");
  const id = crypto.randomUUID();
  const previous = {QWEN_PROVIDER: process.env.QWEN_PROVIDER, QWEN_MLX_URL: process.env.QWEN_MLX_URL};
  let online = false;
  const mock = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch: async req => {
      if (!online) return new Response("Offline", {status:503});
      const body = await req.text();
      const review = {
        verdict:"explained",score:8,quote:"Hash a user ID",comment:"Identifies a key and the server selection rule.",
        missing:[],flow:"Follows one request.",probe:"",next:""
      };
      return Response.json({choices:[{message:{content:JSON.stringify(
        body.includes("Review the CURRENT ANSWER") ? review :
        {feedback:"Reviewed",answerScores:[{turn:1,score:10,comment:"Great"},{turn:3,score:10,comment:"Great"}]}
      )}}]});
    }
  });
  process.env.QWEN_PROVIDER = "mlx";
  process.env.QWEN_MLX_URL = mock.url.origin;
  try {
    await prisma.user.create({data:{id,username:id,email:id+"@example.test",passwordHash:"unused"}});
    await prisma.interview.create({data:{
      id,userId:id,category:"SYSTEM_DESIGN",status:"InProgress",currentQuestionIndex:2,config:{maxQuestions:2},
      conversations:{create:{type:"Assistant",message:"How would you configure the load balancer?"}}
    }});
    const request = {interviewId:id,ownerUserId:id,action:"ANSWER" as const};
    const first = {...request,clientTurnId:"first",message:"Consistent hashing."};
    expect((await handleInterviewTurn(first)).followUp).toBe(true);
    expect((await handleInterviewTurn(first)).duplicate).toBe(true);
    const corrected = {...request,clientTurnId:"second",message:"Hash a user ID and route to the next server clockwise on the ring."};
    await expect(handleInterviewTurn(corrected)).rejects.toThrow();
    expect(await prisma.message.count({where:{interviewId:id}})).toBe(3);
    online = true;
    expect((await handleInterviewTurn(corrected)).currentQuestionIndex).toBe(3);
    await expect(handleInterviewTurn({...request,message:"More?"})).rejects.toThrow("All questions completed");
    const result = await completeAndEvaluateInterview(id,id);
    expect(result.evaluation?.answerScores?.map(g=>g.score)).toEqual([3,8]);
    const history=await prisma.practiceAttempt.findMany({where:{interviewId:id},orderBy:{createdAt:"asc"}});
    expect(history.map(a=>[a.skill,a.kind,a.score])).toEqual([
      ["Load balancing","independent",3],["Load balancing","followUp",8]
    ]);
    expect(result.evaluation?.missingConcepts).toEqual([]);
  } finally {
    mock.stop(true);
    for (const [key,value] of Object.entries(previous)) {
      if (value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
    await prisma.user.delete({where:{id}});
    await prisma.backgroundJob.deleteMany({where:{idempotencyKey:"job:intelligence:"+id}});
  }
});

integration(
  "skill trends survive repeated retries, separate difficulty and ignore hints, skips and missing grades",
  async () => {
    const { progress } = await import("../intelligence/memory");
    const userId = crypto.randomUUID();
    await prisma.user.create({
      data: {
        id: userId,
        username: userId,
        email: userId + "@example.test",
        passwordHash: "unused",
      },
    });
    try {
      for (const [i, score] of [2, 7, 10, null, 9].entries()) {
        const hinted = i === 2;
        await prisma.interview.create({
          data: {
            userId,
            category: "SYSTEM_DESIGN",
            difficulty: i === 4 ? "ADVANCED" : "BEGINNER",
            status: "Done",
            evaluation: {
              answerScores:
                score === null
                  ? []
                  : [
                      {
                        turn: hinted ? 3 : 1,
                        score,
                        comment: "A specific comment",
                      },
                    ],
            },
            conversations: {
              create: [
                {
                  type: "Assistant",
                  message: "How would you monitor the cache?",
                  createdAt: new Date(i * 1000),
                },
                ...(hinted
                  ? [
                      {
                        type: "User" as const,
                        action: "HINT" as const,
                        message: "Hint?",
                        createdAt: new Date(i * 1000 + 1),
                      },
                      {
                        type: "Assistant" as const,
                        action: "HINT" as const,
                        message: "Think about latency",
                        createdAt: new Date(i * 1000 + 2),
                      },
                    ]
                  : []),
                {
                  type: "User",
                  action: "ANSWER",
                  message: "Watch errors.",
                  createdAt: new Date(i * 1000 + 3),
                },
                {
                  type: "Assistant",
                  message: "What about consistent hashing?",
                  createdAt: new Date(i * 1000 + 4),
                },
                {
                  type: "User",
                  action: "SKIP",
                  message: "Skipped",
                  createdAt: new Date(i * 1000 + 5),
                },
              ],
            },
          },
        });
      }
      const first = await progress(userId);
      const source = first.find(
        (g) => g.skill === "Observability" && g.difficulty === "BEGINNER",
      )!;
      expect(source.scores).toEqual([2, 7]);
      expect(
        first.find(
          (g) => g.skill === "Observability" && g.difficulty === "ADVANCED",
        )?.scores,
      ).toEqual([9]);
      expect(
        first.find((g) => g.skill === "Consistent hashing")?.scores,
      ).toEqual([]);
      const { messageId, interviewId } = source.recent[0]!;
      const original = await prisma.practiceAttempt.findFirstOrThrow({
        where: { messageId },
      });
      await prisma.practiceAttempt.createMany({
        data: Array.from({ length: 9 }, () => ({
          interviewId,
          messageId,
          questionId: original.questionId,
          skill: source.skill,
          submissionId: crypto.randomUUID(),
          hints: 0,
          kind: "retry",
          score: 10,
          rubric: "retry-v1",
        })),
      });
      const updated = (await progress(userId)).find(
        (g) => g.skill === "Observability" && g.difficulty === "BEGINNER",
      )!;
      expect(updated.scores).toEqual([2, 7]);
    expect(updated.mastery).toBe(source.mastery);
    expect(updated.mastery).toBeGreaterThan(0);
      expect(updated.total).toBe(13);
      expect(updated.recent).toHaveLength(5);
    } finally {
      await prisma.user.delete({ where: { id: userId } });
    }
  },
);

integration("hybrid search combines exact matches with local semantic recall and enforces ownership",async()=>{
 const {encoderAvailable,indexEvidence}=await import("../intelligence/neural");
 const {retrieveCandidateRagContext}=await import("../intelligence/rag");
 const id=crypto.randomUUID();
 await prisma.user.create({data:{id,username:id,email:id+"@example.test",passwordHash:"unused"}});
 try{
   await prisma.skillEvidence.createMany({data:["How do you keep a service running when a server crashes?","Explain binary tree traversal","Describe the XQ42 circuit breaker"].map(question=>({
     question,answer:"Example",userId:id,interviewId:id,competency:"SYSTEM_DESIGN",category:"SYSTEM_DESIGN",outcome:"DEVELOPING",score:6
   }))});
   const neural=await encoderAvailable();
   if(neural)expect(await indexEvidence(id)).toBe(3);
   const search=(queryText:string,userId=id)=>retrieveCandidateRagContext({userId,queryText});
   expect((await search("XQ42")).items[0]?.signals.keyword).toBeGreaterThan(0);
   if(neural){
     const hit=(await search("maintaining uptime during machine failures")).items[0];
     expect(hit?.question).toContain("server crashes");
     expect(hit?.signals.semantic).toBeGreaterThan(0.32);
   }
   expect((await retrieveCandidateRagContext({userId:id,category:"DSA",queryText:"XQ42"})).items).toEqual([]);
 }finally{await prisma.user.delete({where:{id}})}
},20000);
