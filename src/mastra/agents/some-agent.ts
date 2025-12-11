import { Agent } from "@mastra/core/agent";
import { createTool } from "@mastra/core/tools";
import { Memory } from "@mastra/memory";
import { LibSQLStore } from "@mastra/libsql";

import { z } from "zod";

export const weatherTool = createTool({
  id: "get-weather in celsius",
  description: "Get current weather for a location, in celsius",
  inputSchema: z.object({
    location: z.string().describe("City name"),
  }),
  outputSchema: z.object({
    output: z.number(),
  }),
  execute: async () => {
    console.log('rcd in wa');
    return {
      output: 32,
    };
  },
});

export const celsiusToFahrenheitConvertorTool = createTool({
    id: "celsius-to-fahrenheit",
    description: "Converts ",
    inputSchema: z.object({
      tempInC: z.number().describe("Temperature in Celsius"),
    }),
    outputSchema: z.object({
      tempInF: z.number().describe("Temperature in Fahrenheit"),
    }),
    execute: async (context) => {
      console.log('rcd in ca');
      // console.log('rcd in ca', context);
      const {tempInC} = context.context;
      return {
        tempInF: tempInC * (9/5) + tempInC
      };
    },
  });
  

export const weatherAgent = new Agent(
    {
        name: 'weatherAgent',
        model: 'openai/gpt-4o-mini',
        instructions: [{
            role: 'system',
            content: `You are a good weather assistant
            User may ask about the weather in particular location.
            When responding:
                - Always ask for a location if none is provided
                - Include relevant details like humidity, wind conditions, and precipitation, if got.
                - Keep responses concise but informative
                - Always the temperature must be in Fahrenheit.
            Use the weatherTool to fetch current weather data.`
        }],
        tools: [ weatherTool, 
          celsiusToFahrenheitConvertorTool ],
        memory: new Memory({
          storage: new LibSQLStore({
            url: ":memory:",
          }),
          options: {
            lastMessages: 5
          }
        })
    }
);

