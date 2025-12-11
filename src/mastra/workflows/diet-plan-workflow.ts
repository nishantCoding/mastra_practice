import { createStep, createWorkflow } from "@mastra/core/workflows";
import { Agent } from "@mastra/core/agent";
import { Memory } from "@mastra/memory";
import { LibSQLStore } from "@mastra/libsql";
import z from "zod";

// Memory for storing diet plan interactions
const dietPlanMemory = new Memory({
  storage: new LibSQLStore({ url: ":memory:" }),
  options: { lastMessages: 10 },
});

// Diet plan agent that generates personalized diet plans
export const dietPlanAgent = new Agent({
  name: "dietPlanAgent",
  model: "openai/gpt-4o-mini",
  instructions: [{
    role: "system",
    content: `You are a professional nutritionist and diet planner. 
    Your task is to create personalized, healthy, and balanced diet plans.
    When creating a diet plan:
    - Consider the user's age, weight, height, activity level, and dietary preferences
    - Include breakfast, lunch, dinner, and snacks
    - Provide calorie counts and macronutrient breakdown
    - Suggest healthy, realistic meal options
    - Consider any dietary restrictions or allergies
    - Make the plan sustainable and easy to follow
    - Format the response clearly with meals organized by day`
  }],
  memory: new Memory({
    storage: new LibSQLStore({ url: ":memory:" }),
    options: { lastMessages: 5 }
  })
});

// Step 1: Collect user preferences and information
const collectUserPreferences = createStep({
  id: "collect-user-preferences",
  inputSchema: z.object({
    age: z.number().optional(),
    weight: z.number().optional(),
    height: z.number().optional(),
    activityLevel: z.enum(["sedentary", "lightly_active", "moderately_active", "very_active"]).optional(),
    dietaryPreferences: z.string().optional(),
    allergies: z.string().optional(),
    goals: z.string().optional(), // e.g., "weight loss", "muscle gain", "maintenance"
  }),
  outputSchema: z.object({
    preferencesSummary: z.string(),
  }),
  stateSchema: z.object({
    logs: z.array(z.string()).default([]),
    userPreferences: z.record(z.string(), z.unknown()).optional(),
  }),
  execute: async ({ inputData, state, setState, runId, resourceId }) => {
    const preferences = {
      age: inputData.age,
      weight: inputData.weight,
      height: inputData.height,
      activityLevel: inputData.activityLevel,
      dietaryPreferences: inputData.dietaryPreferences,
      allergies: inputData.allergies,
      goals: inputData.goals,
    };

    const summary = `User preferences collected: Age: ${inputData.age || "N/A"}, Weight: ${inputData.weight || "N/A"}kg, Height: ${inputData.height || "N/A"}cm, Activity: ${inputData.activityLevel || "N/A"}, Goals: ${inputData.goals || "N/A"}, Dietary Preferences: ${inputData.dietaryPreferences || "None"}, Allergies: ${inputData.allergies || "None"}`;
    
    const currentLogs = Array.isArray(state?.logs) ? state.logs : [];
    const nextLogs = [...currentLogs, summary];
    setState({ logs: nextLogs, userPreferences: preferences });

    await dietPlanMemory.saveMessages({
      messages: [{
        id: `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        threadId: `diet-plan-thread-${runId}`,
        resourceId: resourceId || `diet-plan-resource-${runId}`,
        role: "system",
        type: "text",
        content: [{ type: "text", text: summary }],
        createdAt: new Date(),
      }],
      format: "v1",
    });

    return { preferencesSummary: summary };
  },
});

// Step 2: Generate diet plan using LLM
const generateDietPlan = createStep({
  id: "generate-diet-plan",
  inputSchema: z.object({
    preferencesSummary: z.string(),
  }),
  outputSchema: z.object({
    dietPlan: z.string(),
  }),
  stateSchema: z.object({
    logs: z.array(z.string()).default([]),
    userPreferences: z.record(z.string(), z.unknown()).optional(),
  }),
  execute: async ({ inputData, state, mastra, runId, resourceId }) => {
    const preferences = state?.userPreferences || {};
    
    // Build prompt for diet plan generation
    const prompt = `Create a personalized 7-day diet plan based on the following information:
${inputData.preferencesSummary}

Please provide:
1. A detailed meal plan for 7 days (breakfast, lunch, dinner, snacks)
2. Calorie counts for each meal
3. Macronutrient breakdown (protein, carbs, fats)
4. Shopping list suggestions
5. Meal prep tips

Make it practical, healthy, and aligned with the user's goals and preferences.`;

    // Get the agent from Mastra
    const agent = await mastra.getAgent("dietPlanAgent");
    
    // Generate diet plan using the agent
    const response = await agent.generate(
      { role: "user", content: prompt }
    );

    // Extract diet plan from response
    const dietPlan = response.text || "Diet plan generation failed";
    
    const currentLogs = Array.isArray(state?.logs) ? state.logs : [];
    const nextLogs = [...currentLogs, `Diet plan generated successfully`];
    
    await dietPlanMemory.saveMessages({
      messages: [{
        id: `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        threadId: `diet-plan-thread-${runId}`,
        resourceId: resourceId || `diet-plan-resource-${runId}`,
        role: "assistant",
        type: "text",
        content: [{ type: "text", text: `Generated diet plan: ${dietPlan.substring(0, 200)}...` }],
        createdAt: new Date(),
      }],
      format: "v1",
    });

    return { dietPlan };
  },
});

// Step 3: Request user approval/rejection
const requestApproval = createStep({
  id: "request-approval",
  inputSchema: z.object({
    dietPlan: z.string(),
  }),
  outputSchema: z.object({
    decision: z.enum(["approved", "rejected"]),
    feedback: z.string().optional(),
  }),
  suspendSchema: z.object({
    requestedBy: z.string(),
    dietPlan: z.string(),
    prompt: z.string(),
  }),
  resumeSchema: z.object({
    decision: z.enum(["approved", "rejected"]),
    feedback: z.string().optional(),
  }),
  execute: async ({ inputData, suspend, resumeData, runId, resourceId }): Promise<{ decision: "approved" | "rejected"; feedback?: string }> => {
    if (resumeData?.decision === "approved" || resumeData?.decision === "rejected") {
      return { 
        decision: resumeData.decision,
        feedback: resumeData.feedback 
      };
    }

    // Log the suspension
    await dietPlanMemory.saveMessages({
      messages: [{
        id: `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        threadId: `diet-plan-thread-${runId}`,
        resourceId: resourceId || `diet-plan-resource-${runId}`,
        role: "assistant",
        type: "text",
        content: [{ type: "text", text: `Diet plan generated. Awaiting user approval...` }],
        createdAt: new Date(),
      }],
      format: "v1",
    });

    // Suspend for user approval
    await suspend(
      {
        requestedBy: "diet-plan-workflow",
        dietPlan: inputData.dietPlan,
        prompt: `Please review the generated diet plan and approve or reject it. You can also provide feedback for modifications.\n\nDiet Plan:\n${inputData.dietPlan.substring(0, 1000)}${inputData.dietPlan.length > 1000 ? '...' : ''}`,
      },
      { resumeLabel: "await-approval" }
    );

    // Unreachable during suspend
    return { decision: "approved" };
  },
});

// Step 4: Save final result
const saveFinalResult = createStep({
  id: "save-final-result",
  inputSchema: z.object({
    decision: z.enum(["approved", "rejected"]),
    feedback: z.string().optional(),
    dietPlan: z.string().optional(),
  }),
  outputSchema: z.object({
    result: z.object({
      status: z.enum(["approved", "rejected"]),
      dietPlan: z.string().optional(),
      feedback: z.string().optional(),
      logs: z.array(z.string()),
    }),
  }),
  stateSchema: z.object({
    logs: z.array(z.string()).default([]),
    dietPlan: z.string().optional(),
  }),
  execute: async ({ inputData, state, setState, getStepResult }) => {
    // Get diet plan from previous step if available
    const dietPlanData = getStepResult("generate-diet-plan");
    const dietPlan = dietPlanData?.dietPlan || inputData.dietPlan || "";

    const currentLogs = Array.isArray(state?.logs) ? state.logs : [];
    const statusLog = `Final decision: ${inputData.decision}${inputData.feedback ? ` - Feedback: ${inputData.feedback}` : ""}`;
    const updatedLogs = [...currentLogs, statusLog];
    
    setState({ logs: updatedLogs, dietPlan });

    return {
      result: {
        status: inputData.decision,
        dietPlan: inputData.decision === "approved" ? dietPlan : undefined,
        feedback: inputData.feedback,
        logs: updatedLogs,
      },
    };
  },
});

export const dietPlanWorkflow = createWorkflow({
  id: "diet-plan-workflow",
  inputSchema: z.object({
    age: z.number().optional(),
    weight: z.number().optional(),
    height: z.number().optional(),
    activityLevel: z.enum(["sedentary", "lightly_active", "moderately_active", "very_active"]).optional(),
    dietaryPreferences: z.string().optional(),
    allergies: z.string().optional(),
    goals: z.string().optional(),
  }),
  outputSchema: z.object({
    result: z.object({
      status: z.enum(["approved", "rejected"]),
      dietPlan: z.string().optional(),
      feedback: z.string().optional(),
      logs: z.array(z.string()),
    }),
  }),
  options: {
    shouldPersistSnapshot: () => true,
  },
})
  .then(collectUserPreferences)
  .then(generateDietPlan)
  .then(requestApproval)
  .then(saveFinalResult)
  .commit();

// Example usage:
// const run = await dietPlanWorkflow.createRunAsync();
// const result = await run.start({ 
//   inputData: { 
//     age: 30, 
//     weight: 70, 
//     height: 175, 
//     activityLevel: "moderately_active",
//     goals: "weight loss",
//     dietaryPreferences: "vegetarian",
//     allergies: "nuts"
//   } 
// });
// // On suspend, approve or reject in Mastra Studio
// // const resumed = await run.resume({ 
// //   resumeData: { decision: "approved", feedback: "Looks great!" }, 
// //   step: "request-approval" 
// // });

