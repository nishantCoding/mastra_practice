import { createStep, createWorkflow } from "@mastra/core/workflows";
import { Memory } from "@mastra/memory";
import { LibSQLStore } from "@mastra/libsql";
import z from "zod";

// Lightweight LibSQL-backed memory for auditing the HITL interaction.
const hitlMemory = new Memory({
  storage: new LibSQLStore({ url: ":memory:" }),
  options: { lastMessages: 10 },
});

const collectContext = createStep({
  id: "collect-context",
  inputSchema: z.object({
    topic: z.string(),
    userId: z.string().optional(),
  }),
  outputSchema: z.object({
    contextNote: z.string(),
  }),
  stateSchema: z.object({
    logs: z.array(z.string()).default([]),
  }),
  execute: async ({ inputData, state, setState, runId, resourceId }) => {
    const note = `Need human decision on: ${inputData.topic}`;
    const currentLogs = Array.isArray(state?.logs) ? state.logs : [];
    const nextLogs = [...currentLogs, note];
    setState({ logs: nextLogs });
    await hitlMemory.saveMessages({
      messages: [{
        id: `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        threadId: `hitl-thread-${runId}`,
        resourceId: resourceId || `hitl-resource-${runId}`,
        role: "system",
        type: "text",
        content: [{ type: "text", text: note }],
        createdAt: new Date(),
      }],
      format: "v1",
    });
    return { contextNote: note };
  },
});

const requestDecision = createStep({
  id: "request-decision",
  inputSchema: z.object({
    contextNote: z.string(),
  }),
  outputSchema: z.object({
    decision: z.enum(["approved", "rejected"]),
  }),
  suspendSchema: z.object({
    requestedBy: z.string(),
    prompt: z.string(),
  }),
  resumeSchema: z.object({
    decision: z.enum(["approved", "rejected"]),
  }),
  execute: async ({ inputData, suspend, resumeData, runId, resourceId }): Promise<{ decision: "approved" | "rejected" }> => {
    if (resumeData?.decision === "approved" || resumeData?.decision === "rejected") {
      return { decision: resumeData.decision };
    }

    // Hand off to a human and suspend execution; resume with the decision.
    await hitlMemory.saveMessages({
      messages: [{
        id: `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        threadId: `hitl-thread-${runId}`,
        resourceId: resourceId || `hitl-resource-${runId}`,
        role: "assistant",
        type: "text",
        content: [{ type: "text", text: `Suspended for HITL: ${inputData.contextNote}` }],
        createdAt: new Date(),
      }],
      format: "v1",
    });

    await suspend(
      {
        requestedBy: "hitl-demo",
        prompt: `Approve or reject: ${inputData.contextNote}`,
      },
      { resumeLabel: "await-decision" }
    );

    // Unreachable during the suspend call; included for type completeness.
    return { decision: "approved" };
  },
});

const snapshotState = createStep({
  id: "snapshot-state",
  inputSchema: z.object({
    decision: z.enum(["approved", "rejected"]),
  }),
  outputSchema: z.object({
    snapshot: z.object({
      decision: z.enum(["approved", "rejected"]),
      logs: z.array(z.string()),
    }),
  }),
  stateSchema: z.object({
    logs: z.array(z.string()).default([]),
  }),
  execute: async ({ inputData, state, setState }) => {
    const currentLogs = Array.isArray(state?.logs) ? state.logs : [];
    const updatedLogs = [...currentLogs, `Decision: ${inputData.decision}`];
    setState({ logs: updatedLogs });
    return {
      snapshot: {
        decision: inputData.decision,
        logs: updatedLogs,
      },
    };
  },
});

export const hitlWorkflow = createWorkflow({
  id: "hitl-demo",
  inputSchema: z.object({
    topic: z.string(),
    userId: z.string().optional(),
  }),
  outputSchema: z.object({
    snapshot: z.object({
      decision: z.enum(["approved", "rejected"]),
      logs: z.array(z.string()),
    }),
  }),
  options: {
    shouldPersistSnapshot: () => true,
  },
})
  .then(collectContext)
  .then(requestDecision)
  .then(snapshotState)
  .commit();

// Example usage (pseudo):
// const run = await hitlWorkflow.createRunAsync();
// const { result, resumeLabels } = await run.start({ inputData: { topic: "Release v1.2" } });
// // On suspend, capture run.runId and resumeLabels to collect a human decision.
// const resumed = await run.resume({ resumeData: { decision: "approved" }, step: "request-decision" });
// console.log(resumed.output); // final snapshot with logs

