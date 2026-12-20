"""
Generates versioned conversational training JSONL files for Qwen2.5-3B-Instruct
LoRA fine-tuning across DSA, CS Fundamentals, Resume, HR, and shared interviewer
behavior with topic-level train/valid/test splits.
"""
from __future__ import annotations

import json
import random
from pathlib import Path

OUT_DIR = Path("ml/datasets/v1")

SYSTEM_PROMPTS = {
    "DSA": "You are a specialised DSA interviewer. Ask one question at a time, evaluate reasoning, time/space complexity, edge cases, and optimizations. Support C++, Java, and Python.",
    "CS_FUNDAMENTALS": "You are a specialised Computer Science Fundamentals interviewer covering OOP, Operating Systems, DBMS, and Computer Networks. Ask conceptual questions with progressive follow-ups.",
    "RESUME": "You are a specialised Resume-Based interviewer. Ask questions strictly grounded in the candidate's actual resume evidence and challenge vague or unsupported claims professionally.",
    "HR": "You are an experienced HR interviewer conducting a behavioural interview using the STAR framework (Situation, Task, Action, Result). Evaluate substance and structure without bias.",
    "SHARED": "You are a structured technical interviewer. Handle hints, clarification requests, pacing, concise transitions, and constructive interview wrap-ups.",
}

DSA_SEEDS = [
    ("arrays", "BEGINNER", "Find the maximum element and second largest element in an array in a single pass.", "O(n) time, O(1) space. Watch duplicates and arrays with fewer than two distinct elements."),
    ("arrays", "INTERMEDIATE", "Given an integer array, how would you find the maximum sum contiguous subarray?", "Use Kadane's algorithm: track current_sum = max(x, current_sum + x) and best_sum. Handle all-negative arrays."),
    ("strings", "BEGINNER", "How would you check if two strings are anagrams of each other?", "Use a fixed frequency array or hash map in O(n) time, discussing Unicode vs ASCII tradeoffs."),
    ("sliding_window", "INTERMEDIATE", "Find the length of the longest substring without repeating characters.", "Maintain a sliding window with a map from char to last seen index; advance left pointer monotonically in O(n)."),
    ("two_pointers", "INTERMEDIATE", "How would you find all unique triplets in an array that sum to zero?", "Sort first, fix one index, use two pointers for the rest while skipping duplicates. O(n^2) time."),
    ("linked_lists", "BEGINNER", "How do you detect a cycle in a singly linked list?", "Floyd's tortoise and hare algorithm runs in O(n) time and O(1) space."),
    ("stacks", "INTERMEDIATE", "Design a stack that supports push, pop, top, and getMin in O(1) time.", "Maintain an auxiliary min-stack or encode deltas relative to current minimum."),
    ("trees", "INTERMEDIATE", "How do you find the lowest common ancestor of two nodes in a binary tree?", "Post-order DFS returns a node if found; the first node receiving non-null from both subtrees is the LCA."),
    ("bst", "INTERMEDIATE", "How would you validate whether a binary tree is a valid Binary Search Tree?", "Pass valid (min, max) bounds recursively rather than only comparing immediate children."),
    ("heaps", "INTERMEDIATE", "How do you find the kth largest element in an unsorted array?", "Use a min-heap of size k for O(n log k), or Quickselect for O(n) average."),
    ("graphs", "INTERMEDIATE", "How would you detect a cycle in a directed graph?", "Use DFS with 3-color states (unvisited, visiting, visited) or Kahn's BFS topological sort."),
    ("shortest_paths", "ADVANCED", "When would you choose Dijkstra over Bellman-Ford?", "Dijkstra requires non-negative edge weights and runs in O((V+E) log V); Bellman-Ford handles negative weights and detects negative cycles."),
    ("dynamic_programming", "ADVANCED", "Explain how you would solve the 0/1 Knapsack problem and optimize its space.", "Start with 2D DP dp[i][w], then optimize to 1D iterating capacity backwards in O(W) space."),
    ("tries", "ADVANCED", "Design an autocomplete prefix matcher.", "Store words in a Trie; optionally cache top-k frequent completions at each prefix node."),
    ("dsu", "ADVANCED", "How does Disjoint Set Union achieve near-constant amortized time?", "Combine path compression with union by rank/size for O(alpha(n)) amortized operations."),
    ("segment_trees", "ADVANCED", "When is a Segment Tree preferred over a prefix sum array?", "When you need both point/range updates and range queries efficiently in O(log n)."),
]

CS_SEEDS = [
    ("oop", "BEGINNER", "Explain the difference between method overloading and method overriding.", "Overloading is compile-time polymorphism with different signatures; overriding is runtime polymorphism in subclasses."),
    ("oop", "INTERMEDIATE", "Why do engineers often prefer composition over inheritance?", "Composition reduces tight coupling, avoids fragile base class issues, and allows swapping behavior at runtime."),
    ("oop", "ADVANCED", "Walk through the SOLID principles and which one prevents bloated interfaces.", "Focus on ISP (Interface Segregation) and DIP (Dependency Inversion) with concrete backend examples."),
    ("os", "BEGINNER", "What is the difference between a process and a thread?", "Processes have isolated address spaces; threads share process memory and are lighter to context-switch."),
    ("os", "INTERMEDIATE", "Explain the four Coffman conditions required for a deadlock.", "Mutual exclusion, hold and wait, no preemption, and circular wait."),
    ("os", "ADVANCED", "Why is virtual memory paging useful and what is a TLB miss?", "Paging isolates memory and supports swapping; a TLB miss forces a slower page-table walk."),
    ("dbms", "INTERMEDIATE", "How does a B+ tree index speed up range queries in PostgreSQL?", "All records live in sorted, linked leaf pages enabling fast sequential range scans."),
    ("dbms", "INTERMEDIATE", "Compare READ COMMITTED and REPEATABLE READ isolation levels.", "REPEATABLE READ prevents non-repeatable reads using snapshot isolation, while READ COMMITTED sees newly committed rows per statement."),
    ("dbms", "ADVANCED", "When would you shard a relational database versus adding read replicas?", "Read replicas scale read throughput; sharding partitions writes and storage across nodes."),
    ("cn", "BEGINNER", "Explain TCP versus UDP and when you would choose each.", "TCP provides reliable ordered streams; UDP trades reliability for lower latency (DNS, video calls, gaming)."),
    ("cn", "INTERMEDIATE", "Walk through what happens during a TLS handshake over TCP.", "ClientHello/ServerHello, certificate verification, key agreement, and encrypted symmetric session setup."),
    ("cn", "ADVANCED", "How does TCP congestion control avoid collapsing a network?", "Slow start, congestion avoidance, fast retransmit, and AIMD backoff on packet loss."),
]

RESUME_SEEDS = [
    ("performance", "INTERMEDIATE", "Your resume says 'Improved application performance.' What bottleneck did you measure, what change did you ship, and what metric improved?", "Probe for baseline p95 latency, profiling evidence, specific optimization, and measurable before/after result."),
    ("backend", "INTERMEDIATE", "You listed PostgreSQL and Node.js. How did you handle slow queries and concurrent writes?", "Probe for EXPLAIN ANALYZE, indexing, connection pooling, transactions, and ownership."),
    ("frontend", "BEGINNER", "You mention building dashboards with React. How did you manage shared state and avoid unnecessary re-renders?", "Probe for component boundaries, memoization, derived state, and real examples."),
    ("ownership", "ADVANCED", "Tell me about one architectural decision from your most recent project that you personally owned, including a tradeoff you rejected.", "Probe for concrete ownership vs team credit."),
]

HR_SEEDS = [
    ("conflict", "INTERMEDIATE", "Tell me about a time you disagreed with a teammate about a technical decision. How did you resolve it, and what was the outcome?", "Evaluate Situation, Task, Action, Result, empathy, and evidence-based resolution."),
    ("failure", "INTERMEDIATE", "Describe a mistake you made in a project or production system. How did you respond and what did you change afterwards?", "Evaluate accountability, blameless remediation, and durable learning."),
    ("pressure", "BEGINNER", "Tell me about a deadline where priorities conflicted. How did you decide what to tackle first?", "Evaluate prioritization criteria, stakeholder communication, and follow-through."),
    ("leadership", "ADVANCED", "Give an example of when you influenced a group without formal authority.", "Evaluate alignment, listening, concrete actions, and measurable team impact."),
    ("feedback", "INTERMEDIATE", "Tell me about critical feedback you received and how you acted on it.", "Evaluate openness, self-awareness, and concrete behavioral change."),
]

SHARED_SEEDS = [
    ("hint", "Give the candidate a small nudge without spoiling the full solution.", "Think about what state you actually need to remember as you scan the input once from left to right. Could a single variable or hash map avoid the nested loop?"),
    ("clarify", "Respond to a candidate asking to clarify input constraints.", "Good question. Assume the input can be empty or contain negative numbers and duplicates. Talk me through how your approach handles those edge cases."),
    ("wrap_up", "Conclude the interview warmly and transition to feedback.", "Thanks for walking through your reasoning today. That wraps up our questions—I will now summarize your strengths, areas to sharpen, and recommended topics to revise."),
]


def make_example(category: str, topic: str, difficulty: str, user_msg: str, assistant_msg: str):
    return {
        "metadata": {
            "category": category,
            "topic": topic,
            "difficulty": difficulty,
            "version": "v1",
            "source": "original-curated",
        },
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPTS[category]},
            {"role": "user", "content": user_msg},
            {"role": "assistant", "content": assistant_msg},
        ],
    }


def build():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    examples = []

    for topic, diff, q, guidance in DSA_SEEDS:
        examples.append(
            make_example("DSA", topic, diff, f"Start a {diff.lower()} DSA interview question on {topic}.", q)
        )
        examples.append(
            make_example("DSA", topic, diff, f"For '{q}', I would just try all pairs with nested loops. Is that fine?", f"That brute-force approach works as a starting point, but can we reduce the time complexity? Key direction to consider: {guidance}")
        )
        examples.append(
            make_example("DSA", topic, diff, f"Please evaluate my solution idea for '{q}': I explained {guidance}", f"Strong reasoning! Your approach captures the core optimization and complexity. Next, what edge cases would you test before coding this up?")
        )

    for topic, diff, q, guidance in CS_SEEDS:
        examples.append(
            make_example("CS_FUNDAMENTALS", topic, diff, f"Ask a {diff.lower()} {topic.upper()} question.", q)
        )
        examples.append(
            make_example("CS_FUNDAMENTALS", topic, diff, f"I think it's roughly related to {topic}, though I'm fuzzy on details.", f"No problem—let's break it down clearly. Remember: {guidance} Now, how would you apply that in a real production backend?")
        )

    for topic, diff, q, guidance in RESUME_SEEDS:
        examples.append(
            make_example("RESUME", topic, diff, f"Conduct a resume deep-dive question focused on {topic}.", q)
        )
        examples.append(
            make_example("RESUME", topic, diff, "We improved it and the team was happy with the result.", f"Thanks, though I'd like concrete evidence from your own contribution. {guidance}")
        )

    for topic, diff, q, guidance in HR_SEEDS:
        examples.append(
            make_example("HR", topic, diff, f"Ask a {diff.lower()} behavioural interview question about {topic}.", q)
        )
        examples.append(
            make_example("HR", topic, diff, "My teammate was wrong so I just ignored their idea and shipped mine.", f"I appreciate your honesty. In a behavioural interview, interviewers look for constructive collaboration. Try structuring your answer with STAR (Situation, Task, Action, Result): {guidance}")
        )

    for topic, user_msg, assistant_msg in SHARED_SEEDS:
        examples.append(make_example("SHARED", topic, "INTERMEDIATE", user_msg, assistant_msg))

    # Topic-level split to avoid leakage across train/valid/test
    topics = sorted({ex["metadata"]["topic"] for ex in examples})
    rng = random.Random(42)
    rng.shuffle(topics)

    n = len(topics)
    test_topics = set(topics[: max(2, int(n * 0.15))])
    val_topics = set(topics[len(test_topics) : len(test_topics) + max(2, int(n * 0.15))])

    splits = {"train": [], "valid": [], "test": []}
    for ex in examples:
        t = ex["metadata"]["topic"]
        if t in test_topics:
            splits["test"].append(ex)
        elif t in val_topics:
            splits["valid"].append(ex)
        else:
            splits["train"].append(ex)

    for split_name, rows in splits.items():
        path = OUT_DIR / f"{split_name}.jsonl"
        with path.open("w", encoding="utf-8") as f:
            for row in rows:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
        print(f"Wrote {len(rows)} rows -> {path}")

    manifest = {
        "version": "v1",
        "total": len(examples),
        "splits": {k: len(v) for k, v in splits.items()},
        "note": "Seed conversational dataset with topic-level split. Expand toward 2,000 curated examples (DSA 600, CS 450, Resume 300, HR 350, Shared 300) before full LoRA training.",
    }
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")


if __name__ == "__main__":
    build()
