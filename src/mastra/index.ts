import { Mastra } from "@mastra/core/mastra";
import { LibSQLStore } from "@mastra/libsql";
import { weatherAgent } from "./agents/some-agent";
import { hitlWorkflow } from "./workflows/hitl-workflow";
import { dietPlanAgent, dietPlanWorkflow } from "./workflows/diet-plan-workflow";

import z from "zod";

export const mastra = new Mastra({
    agents: { weatherAgent, dietPlanAgent },
    workflows: { hitlWorkflow, dietPlanWorkflow },
    storage: new LibSQLStore({ url: "file:./mastra.db" }), // Required for workflow snapshots
});

const wAgent = await mastra.getAgent('weatherAgent')

const response = wAgent
    .generate(
        { role: 'user', content: 'Whats temperature in Chennai?' },
        {
            structuredOutput: {
                schema: z.object({
                    responseText: z.string(),
                    temperatureInCelsius: z.number(),
                    temperatureInfahrenheit: z.number()
                })
            }
        }
    );
    console.log(await wAgent.getMemory());
// console.log(response);


// const stream = await mastra.getAgent('weatherAgent').stream({role: 'user', content: 'Whats temperature in Pune?'},
//     {
//         onFinish: ({ steps, text, finishReason, usage }) => {
//           console.log({ steps, text, finishReason, usage });
//         },
//     }
// );

// for await (const chunk of stream.textStream) {
//     process.stdout.write(chunk);
//   }
