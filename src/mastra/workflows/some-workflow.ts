import { createStep } from "@mastra/core/workflows";
import z from "zod";

const step1 = createStep({
    id: 'step1',
    inputSchema: z.object({
        i: z.string()
    }),
    outputSchema: z.object({
        o: z.number()
    }),
    execute: async({inputData})=>{
        const {i} = inputData;
        return { o: i.length }
    }
})