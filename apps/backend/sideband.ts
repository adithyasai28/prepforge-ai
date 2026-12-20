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
            content: `You are supposed to interview this user on their computer science intellect. Ask around 2-3 questions based on their experience, asking one question at a time. Please use English only during the interview. Keep responses concise and conversational.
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
