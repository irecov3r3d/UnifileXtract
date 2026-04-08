/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

import React, { useState, useRef, useCallback, useEffect } from 'react';
import { FileItem, ProcessedResult } from './types';
import { processFileWithGemini } from './services/geminiService';
import { processUploadedFiles, createZipFromResults } from './utils/fileUtils';
import { LogTerminal } from './components/LogTerminal';
import { UploadCloud, Play, Download, FileText, FileAudio, FileVideo, FileArchive, File as FileIcon, Trash2, CheckCircle, AlertCircle, Loader2, Mic, Video, Square, ChevronDown } from 'lucide-react';

const App: React.FC = () => {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [results, setResults] = useState<ProcessedResult[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [exportFormat, setExportFormat] = useState<'txt' | 'json' | 'md'>('txt');
  const [showExportMenu, setShowExportMenu] = useState(false);
  
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Cleanup media streams on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const newFiles = await processUploadedFiles(Array.from(e.dataTransfer.files));
      setFiles(prev => [...prev, ...newFiles]);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const newFiles = await processUploadedFiles(Array.from(e.target.files));
      setFiles(prev => [...prev, ...newFiles]);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeFile = (id: string) => {
    setFiles(prev => prev.filter(f => f.id !== id));
    setResults(prev => prev.filter(r => r.fileItem.id !== id));
  };

  const startAudioRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      mediaChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          mediaChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(mediaChunksRef.current, { type: 'audio/webm' });
        const file = new File([audioBlob], `audio_recording_${Date.now()}.webm`, { type: 'audio/webm' });
        const newFiles = await processUploadedFiles([file]);
        setFiles(prev => [...prev, ...newFiles]);
        if (streamRef.current) {
          streamRef.current.getTracks().forEach(track => track.stop());
        }
      };

      mediaRecorder.start();
      setIsRecordingAudio(true);
    } catch (err) {
      console.error("Error accessing microphone:", err);
      alert("Could not access microphone. Please check permissions.");
    }
  };

  const stopAudioRecording = () => {
    if (mediaRecorderRef.current && isRecordingAudio) {
      mediaRecorderRef.current.stop();
      setIsRecordingAudio(false);
    }
  };

  const startVideoRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      streamRef.current = stream;
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
        videoPreviewRef.current.play();
      }
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      mediaChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          mediaChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const videoBlob = new Blob(mediaChunksRef.current, { type: 'video/webm' });
        const file = new File([videoBlob], `video_recording_${Date.now()}.webm`, { type: 'video/webm' });
        const newFiles = await processUploadedFiles([file]);
        setFiles(prev => [...prev, ...newFiles]);
        if (streamRef.current) {
          streamRef.current.getTracks().forEach(track => track.stop());
        }
        if (videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = null;
        }
      };

      mediaRecorder.start();
      setIsRecordingVideo(true);
    } catch (err) {
      console.error("Error accessing camera:", err);
      alert("Could not access camera. Please check permissions.");
    }
  };

  const stopVideoRecording = () => {
    if (mediaRecorderRef.current && isRecordingVideo) {
      mediaRecorderRef.current.stop();
      setIsRecordingVideo(false);
    }
  };

  const processQueue = async () => {
    const pendingFiles = files.filter(f => f.status === 'pending' || f.status === 'error');
    if (pendingFiles.length === 0 || isProcessing) return;
    
    setIsProcessing(true);

    // Mark all pending files as processing
    setFiles(prev => prev.map(f => pendingFiles.some(pf => pf.id === f.id) ? { ...f, status: 'processing' } : f));

    // Process files in parallel
    await Promise.all(pendingFiles.map(async (file) => {
      const start = performance.now();
      const { extractedText, logs } = await processFileWithGemini(file);
      const duration = performance.now() - start;

      const updatedFile: FileItem = {
        ...file,
        status: extractedText ? 'completed' : 'error',
        extractedText: extractedText || undefined,
        error: extractedText ? undefined : logs[logs.length - 1]
      };

      setFiles(prev => prev.map(f => f.id === file.id ? updatedFile : f));
      
      setResults(prev => {
        const existing = prev.find(r => r.fileItem.id === file.id);
        if (existing) {
          return prev.map(r => r.fileItem.id === file.id ? { ...r, fileItem: updatedFile, logs, durationMs: duration } : r);
        }
        return [...prev, { id: file.id, fileItem: updatedFile, logs, durationMs: duration }];
      });
    }));

    setIsProcessing(false);
  };

  const downloadAll = async () => {
    const completedFiles = files.filter(f => f.status === 'completed' && f.extractedText);
    if (completedFiles.length === 0) return;
    
    const zipBlob = await createZipFromResults(completedFiles, exportFormat);
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `extracted_results_${Date.now()}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setShowExportMenu(false);
  };

  const getFileIcon = (type: string, name: string) => {
    if (type.startsWith('audio/') || name.endsWith('.mp3') || name.endsWith('.wav') || name.endsWith('.m4a') || name.endsWith('.webm')) return <FileAudio size={20} className="text-purple-400" />;
    if (type.startsWith('video/') || name.endsWith('.mp4') || name.endsWith('.webm')) return <FileVideo size={20} className="text-pink-400" />;
    if (type.startsWith('text/') || name.endsWith('.txt') || name.endsWith('.md') || name.endsWith('.json') || name.endsWith('.yaml')) return <FileText size={20} className="text-blue-400" />;
    if (type === 'application/zip' || name.endsWith('.zip')) return <FileArchive size={20} className="text-yellow-400" />;
    return <FileIcon size={20} className="text-gray-400" />;
  };

  const latestResult = results.length > 0 ? results[results.length - 1] : null;

  return (
    <div className="min-h-screen bg-[#121212] text-[#E3E3E3] p-6 font-sans">
      <header className="max-w-[1600px] mx-auto mb-8 flex flex-col md:flex-row justify-between items-center pb-6 border-b border-[#444746]">
        <div className="flex items-center gap-4">
          <div className="bg-[#1E1E1E] p-3 rounded-2xl shadow-lg border border-[#444746]">
            <UploadCloud className="text-[#8AB4F8]" size={28} />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-normal text-[#E3E3E3] tracking-tight">
              Universal File Extractor
            </h1>
            <p className="text-[#C4C7C5] text-sm mt-1 max-w-3xl">
              Extract text and speech from PDF, DOCX, Audio, Video, and ZIP archives using <span className="text-[#78D9EC] font-medium">Gemini 3.1 Pro</span>.
            </p>
          </div>
        </div>
        
        <div className="flex gap-4 mt-6 md:mt-0">
          <div className="relative">
            <button 
              onClick={() => setShowExportMenu(!showExportMenu)}
              disabled={files.filter(f => f.status === 'completed').length === 0}
              className="flex items-center gap-2 px-6 py-3 rounded-full border border-[#8AB4F8] text-[#8AB4F8] hover:bg-[#8AB4F8]/10 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm font-medium tracking-wide uppercase"
            >
              <Download size={18} />
              Export ({exportFormat.toUpperCase()})
              <ChevronDown size={16} />
            </button>
            {showExportMenu && (
              <div className="absolute right-0 mt-2 w-48 bg-[#1E1E1E] border border-[#444746] rounded-xl shadow-xl overflow-hidden z-50">
                <button onClick={() => { setExportFormat('txt'); downloadAll(); }} className="w-full text-left px-4 py-3 hover:bg-[#2B2B2B] text-sm flex items-center gap-2">
                  <FileText size={16} className="text-blue-400" /> As Text Files (.txt)
                </button>
                <button onClick={() => { setExportFormat('md'); downloadAll(); }} className="w-full text-left px-4 py-3 hover:bg-[#2B2B2B] text-sm flex items-center gap-2">
                  <FileText size={16} className="text-green-400" /> As Markdown (.md)
                </button>
                <button onClick={() => { setExportFormat('json'); downloadAll(); }} className="w-full text-left px-4 py-3 hover:bg-[#2B2B2B] text-sm flex items-center gap-2">
                  <FileIcon size={16} className="text-yellow-400" /> As Single JSON
                </button>
              </div>
            )}
          </div>
          <button 
            onClick={processQueue}
            disabled={isProcessing || files.filter(f => f.status === 'pending' || f.status === 'error').length === 0}
            className={`flex items-center gap-2 px-8 py-3 rounded-full text-sm font-medium tracking-wide uppercase transition-all shadow-md ${
              isProcessing || files.filter(f => f.status === 'pending' || f.status === 'error').length === 0
                ? 'bg-[#1E1E1E] text-[#757775] cursor-not-allowed shadow-none' 
                : 'bg-[#8AB4F8] text-[#001D35] hover:bg-[#A8C7FA] shadow-lg shadow-[#8AB4F8]/20'
            }`}
          >
            {isProcessing ? <Loader2 size={18} className="animate-spin" /> : <Play size={18} fill="currentColor" />}
            {isProcessing ? 'Processing...' : 'Extract All'}
          </button>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Left Col: Upload & Queue */}
        <section className="lg:col-span-4 flex flex-col gap-6 lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)]">
           
           <div className="flex flex-col gap-4">
             <div 
               className={`border-2 border-dashed rounded-2xl p-8 text-center transition-colors cursor-pointer ${isDragging ? 'border-[#8AB4F8] bg-[#8AB4F8]/10' : 'border-[#444746] hover:border-[#8AB4F8]/50 bg-[#1E1E1E]'}`}
               onDragOver={handleDragOver}
               onDragLeave={handleDragLeave}
               onDrop={handleDrop}
               onClick={() => fileInputRef.current?.click()}
             >
               <input type="file" multiple ref={fileInputRef} className="hidden" onChange={handleFileSelect} />
               <UploadCloud size={48} className="mx-auto text-[#8AB4F8] mb-4 opacity-80" />
               <h3 className="text-lg font-medium text-[#E3E3E3] mb-2">Drag & Drop Files Here</h3>
               <p className="text-sm text-[#C4C7C5]">Supports Text, PDF, DOCX, MP3, MP4, ZIP, etc.</p>
             </div>

             <div className="grid grid-cols-2 gap-4">
               {isRecordingAudio ? (
                 <button onClick={stopAudioRecording} className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl bg-red-500/20 border border-red-500/50 text-red-400 hover:bg-red-500/30 transition-colors animate-pulse">
                   <Square size={24} fill="currentColor" />
                   <span className="text-sm font-medium">Stop Audio</span>
                 </button>
               ) : (
                 <button onClick={startAudioRecording} disabled={isRecordingVideo} className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl bg-[#1E1E1E] border border-[#444746] hover:border-[#8AB4F8]/50 text-[#E3E3E3] transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
                   <Mic size={24} className="text-purple-400" />
                   <span className="text-sm font-medium">Record Audio</span>
                 </button>
               )}

               {isRecordingVideo ? (
                 <button onClick={stopVideoRecording} className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl bg-red-500/20 border border-red-500/50 text-red-400 hover:bg-red-500/30 transition-colors animate-pulse">
                   <Square size={24} fill="currentColor" />
                   <span className="text-sm font-medium">Stop Video</span>
                 </button>
               ) : (
                 <button onClick={startVideoRecording} disabled={isRecordingAudio} className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl bg-[#1E1E1E] border border-[#444746] hover:border-[#8AB4F8]/50 text-[#E3E3E3] transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
                   <Video size={24} className="text-pink-400" />
                   <span className="text-sm font-medium">Record Video</span>
                 </button>
               )}
             </div>

             {/* Video Preview */}
             <div className={`rounded-xl overflow-hidden bg-black border border-[#444746] transition-all duration-300 ${isRecordingVideo ? 'h-48 opacity-100' : 'h-0 opacity-0 border-none'}`}>
               <video ref={videoPreviewRef} className="w-full h-full object-cover" muted playsInline />
             </div>
           </div>

           <div className="flex flex-col gap-4 flex-1 min-h-0">
               <div className="flex justify-between items-center px-2">
                    <h2 className="text-lg font-medium text-[#E3E3E3] flex items-center gap-2">
                        Files Queue
                    </h2>
                    <span className="bg-[#1E1E1E] border border-[#444746] text-[#E3E3E3] text-xs font-bold px-3 py-1 rounded-full">{files.length}</span>
               </div>
               
               <div className="bg-[#1E1E1E] rounded-[24px] p-2 flex-1 shadow-sm border border-[#444746] overflow-hidden flex flex-col min-h-[200px]">
                 <div className="flex-1 overflow-y-auto space-y-2 p-2 custom-scrollbar">
                   {files.length === 0 && (
                     <div className="flex flex-col items-center justify-center h-full text-[#757775]">
                        <span className="italic text-sm">No files uploaded</span>
                     </div>
                   )}
                   {files.map((item) => (
                     <div key={item.id} className="bg-[#2B2B2B] p-3 rounded-xl border border-transparent hover:border-[#8AB4F8]/30 transition-all group flex items-center justify-between">
                       <div className="flex items-center gap-3 overflow-hidden">
                         {getFileIcon(item.type, item.name)}
                         <div className="truncate">
                           <div className="text-sm text-[#E3E3E3] font-medium truncate" title={item.name}>{item.name}</div>
                           <div className="text-[10px] text-[#C4C7C5]">{(item.size / 1024).toFixed(1)} KB</div>
                         </div>
                       </div>
                       <div className="flex items-center gap-3 shrink-0">
                         {item.status === 'pending' && <span className="w-2 h-2 rounded-full bg-gray-500"></span>}
                         {item.status === 'processing' && <Loader2 size={16} className="text-[#8AB4F8] animate-spin" />}
                         {item.status === 'completed' && <CheckCircle size={16} className="text-green-400" />}
                         {item.status === 'error' && <AlertCircle size={16} className="text-red-400" title={item.error} />}
                         <button onClick={(e) => { e.stopPropagation(); removeFile(item.id); }} className="text-[#757775] hover:text-red-400 transition-colors">
                           <Trash2 size={16} />
                         </button>
                       </div>
                     </div>
                   ))}
                 </div>
               </div>
           </div>

           <div className="h-[200px] shrink-0 flex flex-col gap-2">
               <div className="flex-1 bg-[#1E1E1E] rounded-2xl border border-[#444746] overflow-hidden shadow-lg">
                  <LogTerminal logs={latestResult ? latestResult.logs : []} type="flash" />
               </div>
           </div>

        </section>

        {/* Right Col: Results */}
        <section className="lg:col-span-8 flex flex-col gap-6">
          <div className="bg-[#121212] rounded-[32px] border border-[#444746] p-1 shadow-2xl relative flex flex-col min-h-[800px]">
             <div className="absolute inset-0 opacity-10 pointer-events-none" style={{ backgroundImage: 'radial-gradient(#444746 1px, transparent 1px)', backgroundSize: '24px 24px' }}></div>

             <div className="sticky top-0 z-30 p-6 flex justify-between items-center bg-[#1E1E1E]/90 backdrop-blur-md rounded-t-[28px] border-b border-[#444746]">
                <div className="flex items-center gap-3">
                   <div className="w-10 h-10 rounded-full bg-[#004A77] flex items-center justify-center">
                      <FileText className="text-[#78D9EC]" size={20} />
                   </div>
                   <div>
                       <h2 className="text-lg font-medium text-[#E3E3E3]">Extracted Content</h2>
                       <p className="text-xs text-[#C4C7C5]">View the text and speech extracted from your files.</p>
                   </div>
                </div>
             </div>

             <div className="relative z-10 p-6 pb-20">
                {results.length === 0 ? (
                    <div className="flex flex-col items-center justify-center min-h-[600px] opacity-30">
                        <FileText size={80} className="mb-4 text-[#8AB4F8]" />
                        <p className="text-xl">No Results Yet</p>
                        <p className="text-sm mt-2">Upload files and click "Extract All"</p>
                    </div>
                ) : (
                    <div className="space-y-8">
                        {results.map((result) => (
                            <div key={result.id} className="bg-[#1E1E1E] border border-[#444746] rounded-2xl overflow-hidden shadow-lg">
                                <div className="bg-[#2B2B2B] px-4 py-3 border-b border-[#444746] flex justify-between items-center">
                                    <div className="flex items-center gap-2">
                                        {getFileIcon(result.fileItem.type, result.fileItem.name)}
                                        <span className="font-medium text-[#E3E3E3]">{result.fileItem.name}</span>
                                    </div>
                                    <span className="text-xs text-[#C4C7C5] font-mono">{result.durationMs.toFixed(0)}ms</span>
                                </div>
                                <div className="p-4 max-h-[400px] overflow-y-auto custom-scrollbar bg-[#121212]">
                                    {result.fileItem.status === 'processing' ? (
                                        <div className="flex items-center justify-center py-12 text-[#8AB4F8]">
                                            <Loader2 size={32} className="animate-spin" />
                                        </div>
                                    ) : result.fileItem.status === 'error' ? (
                                        <div className="text-red-400 p-4 bg-red-400/10 rounded-lg">
                                            {result.fileItem.error || 'An error occurred during extraction.'}
                                        </div>
                                    ) : (
                                        <pre className="text-sm text-[#E3E3E3] whitespace-pre-wrap font-sans leading-relaxed">
                                            {result.fileItem.extractedText}
                                        </pre>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
             </div>
          </div>
        </section>

      </main>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background-color: #444746;
          border-radius: 20px;
        }
      `}</style>
    </div>
  );
};

export default App;
