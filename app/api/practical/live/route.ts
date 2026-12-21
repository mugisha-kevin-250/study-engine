import { NextResponse } from "next/server";
import { generateWithPracticalGemini } from "@/lib/server/practical-gemini";
import { practicalDb, ObjectId } from "@/lib/server/practical-db";
import { requirePracticalUser } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function fail(error: unknown) {
  const message = error instanceof Error ? error.message : "Unexpected live-assessment error";
  const status = message === "AUTH_REQUIRED" ? 401 : /Mongo|TLS|SSL|ECONN|ETIMEDOUT|server selection|topology|connection/i.test(message) ? 503 : 400;
  console.error("[practical-live]", message);
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const body = await request.json();
    const sessionId = String(body.sessionId || "");
    if (!ObjectId.isValid(sessionId)) throw new Error("Invalid practical session.");
    const db = await practicalDb();
    const session = await db.collection("practical_sessions").findOne({ _id: new ObjectId(sessionId), studentUid: user.uid });
    if (!session) throw new Error("Practical session not found.");
    if (session.status !== "recording") throw new Error("This practical session is no longer active.");
    const task = await db.collection("practical_tasks").findOne({ _id: session.taskId });
    if (!task) throw new Error("Assessment instructions were not found.");

    if (body.action === "finish") {
      const assessment = session.liveAssessment;
      if (!assessment || !Number.isFinite(Number(assessment.totalScore))) {
        throw new Error("Gemini has not produced a mark yet. Keep monitoring active and try again.");
      }
      const now = new Date();
      await db.collection("practical_sessions").updateOne(
        { _id: session._id, studentUid: user.uid, status: "recording" },
        { $set: {
          status: "marked",
          submittedAt: now,
          aiAssessment: assessment,
          finalScore: Math.max(0, Math.min(100, Number(assessment.totalScore))),
          aiAssessedAt: now,
          aiAssessedBy: "gemini-live-screen",
          gradingMode: "live-transient-frames",
          updatedAt: now
        } }
      );
      return NextResponse.json({ finished: true, score: assessment.totalScore, assessment });
    }

    if (body.action !== "frame") throw new Error("Unknown live-monitoring action.");
    const dataUrl = String(body.frame || "");
    const match = dataUrl.match(/^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) throw new Error("A valid JPEG or PNG live frame is required.");
    const mimeType = match[1] === "png" ? "image/png" : "image/jpeg";
    const imageData = match[2];
    if (imageData.length > 1_500_000) throw new Error("Live frame is too large. Reduce the screen capture quality.");

    const recent = Array.isArray(session.liveObservations) ? session.liveObservations.slice(-8) : [];
    const prompt = `You are the live visual assessor for a Rwanda TVET practical examination. This is a transient live frame from a student's currently shared screen, not a submitted screenshot file. Inspect only what is visible now, compare it with the task and rubric, and use the previous text-only observations to understand progress. Do not claim to have seen actions between frames. Do not infer hidden work, physical workmanship, safety, or actions outside the screen. If the task requires physical work, state that a teacher must verify those parts in person. Give a cautious provisional score based only on visible evidence so far; do not penalize a student just because a step is not yet visible. Return strict JSON only:
{"totalScore":number,"maxScore":100,"progress":"short description","criterionScores":[{"criterion":"exact rubric criterion","score":number,"maxScore":number,"feedback":"brief evidence-based note"}],"strengths":["..."],"nextSteps":["..."],"confidence":"low|medium|high","evidenceLimitations":["..."]}
TASK: ${task.title}
TRADE: ${task.trade}
LEVEL: ${task.level}
SOFTWARE / TOOLS: ${task.software || "Any"}
STUDENT INSTRUCTIONS: ${task.instructions}
TEACHER MARKING INSTRUCTIONS: ${task.markingInstructions || task.instructions}
RUBRIC: ${JSON.stringify(task.rubric || [])}
REQUIRED DELIVERABLES: ${JSON.stringify(task.requiredDeliverables || [])}
PREVIOUS TEXT-ONLY OBSERVATIONS: ${JSON.stringify(recent)}
This is a continuous assessment checkpoint. Score only evidence visible in this frame and prior observations. Keep criterion scores within their rubric maximums and calculate totalScore as the sum of criterion scores divided by total rubric points, multiplied by 100, rounded to one decimal. If insufficient evidence exists, use a conservative provisional score and explicitly identify what remains unverified.`;
    const { result, model } = await generateWithPracticalGemini(
      [{ text: prompt }, { inlineData: { mimeType, data: imageData } }],
      { responseMimeType: "application/json", temperature: 0.1 }
    );
    const raw = result.response.text().replace(/^\`\`\`json\s*/i, "").replace(/\s*\`\`\`$/, "");
    const assessment = JSON.parse(raw);
    const score = Number(assessment.totalScore);
    if (!Number.isFinite(score)) throw new Error("Gemini did not return a numeric live mark.");
    assessment.totalScore = Math.max(0, Math.min(100, score));
    const observation = {
      at: new Date(),
      progress: String(assessment.progress || "").slice(0, 500),
      score: assessment.totalScore,
      confidence: String(assessment.confidence || "low").slice(0, 20),
      nextSteps: Array.isArray(assessment.nextSteps) ? assessment.nextSteps.slice(0, 6).map((v: unknown) => String(v).slice(0, 240)) : []
    };
    await db.collection("practical_sessions").updateOne(
      { _id: session._id, studentUid: user.uid, status: "recording" },
      { $set: { liveAssessment: assessment, liveScore: assessment.totalScore, lastLiveAssessmentAt: observation.at, updatedAt: observation.at },
        $push: { liveObservations: { $each: [observation], $slice: -60 } } as never }
    );
    return NextResponse.json({ score: assessment.totalScore, progress: observation.progress, confidence: observation.confidence, nextSteps: observation.nextSteps, model });
  } catch (error) {
    return fail(error);
  }
}
