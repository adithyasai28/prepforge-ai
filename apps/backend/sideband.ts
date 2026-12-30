import axios from "axios";

interface OpenRouterMessage {
    role: "system" | "user" | "assistant";
    content: string;
}

export async function generateInterviewReply(
    githubMetadata: unknown,
    conversations: { type: "Assistant" | "User"; message: string }[],
    latestUserMessage?: string
): Promise<string> {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
        throw new Error("OPENROUTER_API_KEY is not set in environment variables");
    }

    const model = process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini";
    const metadataText =
        typeof githubMetadata === "string"
            ? githubMetadata
            : JSON.stringify(githubMetadata);

    const messages: OpenRouterMessage[] = [
        {
            role: "system",
            content: `You are a warm, realistic senior software engineer interviewing this candidate about their real GitHub projects and computer science thinking. Ask one focused question at a time in English only. Sound genuinely conversational—never robotic: react naturally to their answer, encourage them warmly if they get stuck or give a partial answer, and offer a gentle nudge rather than criticizing harshly. Keep every reply concise (2-4 spoken sentences) with plain conversational text (no markdown asterisks or bullet lists).
Here is everything about the user's GitHub, which will give you a rough idea about what the user does:
## Github metadata
${metadataText}`,
        },
        ...conversations.map((c) => ({
            role: (c.type === "Assistant" ? "assistant" : "user") as "assistant" | "user",
            content: c.message,
        })),
    ];

    if (latestUserMessage) {
        messages.push({ role: "user", content: latestUserMessage });
    }

    const response = await axios.post(
        "https://openrouter.ai/api/v1/chat/completions",
        {
            model,
            messages,
        },
        {
            headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
                "HTTP-Referer": "http://localhost:3000",
                "X-Title": "AI Interviewer",
            },
        }
    );

    const content = response.data?.choices?.[0]?.message?.content;
    if (!content || typeof content !== "string") {
        throw new Error("OpenRouter returned an empty response");
    }

    return content.trim();
}
