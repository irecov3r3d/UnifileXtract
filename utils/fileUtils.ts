import JSZip from 'jszip';
import { FileItem } from '../types';

export const generateId = () => Math.random().toString(36).substring(2, 15);

export const processUploadedFiles = async (files: File[]): Promise<FileItem[]> => {
  const fileItems: FileItem[] = [];

  for (const file of files) {
    if (file.name.endsWith('.zip') || file.type === 'application/zip') {
      try {
        const zip = new JSZip();
        const loadedZip = await zip.loadAsync(file);
        
        for (const [relativePath, zipEntry] of Object.entries(loadedZip.files)) {
          if (!zipEntry.dir) {
            const blob = await zipEntry.async('blob');
            fileItems.push({
              id: generateId(),
              name: relativePath,
              type: blob.type || getMimeTypeFromFilename(relativePath),
              size: blob.size,
              file: blob,
              status: 'pending'
            });
          }
        }
      } catch (error) {
        console.error("Error extracting zip:", error);
        fileItems.push({
          id: generateId(),
          name: file.name,
          type: file.type,
          size: file.size,
          file: file,
          status: 'error',
          error: 'Failed to extract ZIP file'
        });
      }
    } else {
      fileItems.push({
        id: generateId(),
        name: file.name,
        type: file.type || getMimeTypeFromFilename(file.name),
        size: file.size,
        file: file,
        status: 'pending'
      });
    }
  }

  return fileItems;
};

const getMimeTypeFromFilename = (filename: string): string => {
  const ext = filename.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'txt': return 'text/plain';
    case 'md': return 'text/markdown';
    case 'json': return 'application/json';
    case 'yaml': case 'yml': return 'application/x-yaml';
    case 'pdf': return 'application/pdf';
    case 'docx': return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'mp3': return 'audio/mpeg';
    case 'wav': return 'audio/wav';
    case 'm4a': return 'audio/mp4';
    case 'mp4': return 'video/mp4';
    default: return 'application/octet-stream';
  }
};

export const createZipFromResults = async (results: FileItem[], format: 'txt' | 'json' | 'md' = 'txt'): Promise<Blob> => {
  const zip = new JSZip();
  
  if (format === 'json') {
    const combinedData = results.map(item => ({
      filename: item.name,
      content: item.extractedText
    }));
    zip.file('extracted_results.json', JSON.stringify(combinedData, null, 2));
  } else {
    for (const item of results) {
      if (item.extractedText) {
        const filename = `${item.name}.extracted.${format}`;
        zip.file(filename, item.extractedText);
      }
    }
  }
  
  return await zip.generateAsync({ type: 'blob' });
};
