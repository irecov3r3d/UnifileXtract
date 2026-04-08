/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

export interface FileItem {
  id: string;
  name: string;
  type: string;
  size: number;
  file: File | Blob;
  status: 'pending' | 'processing' | 'completed' | 'error';
  extractedText?: string;
  error?: string;
}

export interface ProcessedResult {
  id: string;
  fileItem: FileItem;
  logs: string[];
  durationMs: number;
}

