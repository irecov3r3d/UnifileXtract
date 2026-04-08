/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

import { GoogleGenAI } from "@google/genai";
import { FileItem, ProcessedResult } from "../types";

const getClient = () => {
  const apiKey = process.env.API_KEY;
  if (!apiKey) throw new Error("API Key not found");
  return new GoogleGenAI({ apiKey });
};

const fileToBase64 = (file: File | Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const result = reader.result as string;
      // Remove data:MIME_TYPE;base64, prefix
      const base64 = result.split(',')[1];
      resolve(base64);
    };
    reader.onerror = error => reject(error);
  });
};

const fileToText = (file: File | Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsText(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = error => reject(error);
  });
};

export const processFileWithGemini = async (item: FileItem): Promise<{ extractedText: string | null, logs: string[] }> => {
  try {
    const ai = getClient();
    
    const isTextBased = ['text/plain', 'text/markdown', 'application/json', 'application/x-yaml'].includes(item.type) || 
                        item.name.endsWith('.txt') || item.name.endsWith('.md') || item.name.endsWith('.json') || item.name.endsWith('.yaml') || item.name.endsWith('.yml');
    
    let parts: any[] = [];
    
    if (isTextBased) {
      const textContent = await fileToText(item.file);
      parts.push({ text: `Extract the main text/content from this file:\n\n${textContent}` });
    } else {
      const base64Data = await fileToBase64(item.file);
      parts.push({
        inlineData: {
          data: base64Data,
          mimeType: item.type || 'application/octet-stream'
        }
      });
      parts.push({ text: 'Extract all text, speech, or meaningful content from this file. If it is audio or video, transcribe the speech. If it is a document, extract the text.' });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.1-pro-preview',
      contents: { parts },
      config: {
        temperature: 0.1,
      }
    });

    return {
      extractedText: response.text || "",
      logs: [
        `Ingested File: ${item.name}`,
        `Type: ${item.type}`,
        `Analyzed content...`,
        `Extraction complete.`
      ]
    };
  } catch (error) {
    console.error("Gemini Error:", error);
    return {
      extractedText: null,
      logs: [`Error: ${error instanceof Error ? error.message : String(error)}`]
    };
  }
};
