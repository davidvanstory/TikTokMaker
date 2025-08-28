// Import all modules
import { loadFFmpeg, extractAudio, extractVideoSegment, cleanupFFmpeg } from './ffmpeg-helper.js';
import { transcribeAudio, getTranscriptSegment } from './transcription.js';
import { analyzeTranscript, formatAnalysisError } from './ai-analysis.js';
import { generateCaptionSegments, applyCaptionsToVideo, validateCaptionTimings, optimizeCaptionSegments } from './caption-generator.js';

// Video data storage
let videoFile = null;
let videoBlob = null;
let videoDuration = 0;
let transcriptData = null;
let clipBounds = null;
let ffmpeg = null;

// Debug mode flag (set via console or URL parameter)
const DEBUG_MODE = window.location.search.includes('debug=true');

// Debug logging function
function debugLog(message, type = 'info') {
    const timestamp = new Date().toLocaleTimeString();
    const logMessage = `[${timestamp}] ${message}`;
    
    // Always log to console
    switch(type) {
        case 'error':
            console.error(logMessage);
            break;
        case 'warn':
            console.warn(logMessage);
            break;
        default:
            console.log(logMessage);
    }
    
    // Add to debug panel if in debug mode
    if (DEBUG_MODE) {
        const debugPanel = document.getElementById('debugPanel');
        const debugLogDiv = document.getElementById('debugLog');
        
        if (debugPanel && debugLogDiv) {
            debugPanel.style.display = 'block';
            const color = type === 'error' ? '#f00' : type === 'warn' ? '#ff0' : '#0f0';
            debugLogDiv.innerHTML += `<div style="color: ${color}">${logMessage}</div>`;
            debugLogDiv.scrollTop = debugLogDiv.scrollHeight;
        }
    }
}

// DOM Elements
const elements = {
    uploadBox: document.getElementById('uploadBox'),
    videoInput: document.getElementById('videoInput'),
    uploadSection: document.getElementById('uploadSection'),
    videoSection: document.getElementById('videoSection'),
    processingSection: document.getElementById('processingSection'),
    resultSection: document.getElementById('resultSection'),
    videoPlayer: document.getElementById('videoPlayer'),
    videoName: document.getElementById('videoName'),
    videoDuration: document.getElementById('videoDuration'),
    videoSize: document.getElementById('videoSize'),
    processBtn: document.getElementById('processBtn'),
    openaiKey: document.getElementById('openaiKey'),
    clipDuration: document.getElementById('clipDuration'),
    durationValue: document.getElementById('durationValue'),
    clipInstructions: document.getElementById('clipInstructions'),
    downloadBtn: document.getElementById('downloadBtn'),
    newClipBtn: document.getElementById('newClipBtn'),
    resultVideo: document.getElementById('resultVideo'),
    transcriptText: document.getElementById('transcriptText'),
    uploadProgress: document.getElementById('uploadProgress'),
    progressFill: document.getElementById('progressFill'),
    progressPercent: document.getElementById('progressPercent')
};

// Initialize event listeners
function initializeApp() {
    // Upload events
    elements.uploadBox.addEventListener('click', () => elements.videoInput.click());
    elements.videoInput.addEventListener('change', handleFileSelect);
    
    // Drag and drop
    elements.uploadBox.addEventListener('dragover', handleDragOver);
    elements.uploadBox.addEventListener('dragleave', handleDragLeave);
    elements.uploadBox.addEventListener('drop', handleDrop);
    
    // Suggestion chips - populate clip instructions when clicked
    document.querySelectorAll('.suggestion-chip').forEach(chip => {
        chip.addEventListener('click', (e) => {
            const suggestion = e.target.getAttribute('data-suggestion');
            elements.clipInstructions.value = suggestion;
            elements.clipInstructions.focus();
        });
    });
    
    // Duration slider
    elements.clipDuration.addEventListener('input', (e) => {
        elements.durationValue.textContent = e.target.value;
    });
    
    // Process button
    elements.processBtn.addEventListener('click', processVideo);
    
    // Result actions
    elements.downloadBtn.addEventListener('click', downloadVideo);
    elements.newClipBtn.addEventListener('click', resetApp);
    
    // Load saved API key
    const savedKey = sessionStorage.getItem('openai_api_key');
    if (savedKey) {
        elements.openaiKey.value = savedKey;
    }
    
    // Save API key on change
    elements.openaiKey.addEventListener('input', (e) => {
        sessionStorage.setItem('openai_api_key', e.target.value);
    });
}

// File handling functions
function handleFileSelect(e) {
    const file = e.target.files[0];
    if (file) {
        validateAndLoadVideo(file);
    }
}

function handleDragOver(e) {
    e.preventDefault();
    elements.uploadBox.classList.add('dragover');
}

function handleDragLeave(e) {
    e.preventDefault();
    elements.uploadBox.classList.remove('dragover');
}

function handleDrop(e) {
    e.preventDefault();
    elements.uploadBox.classList.remove('dragover');
    
    const files = e.dataTransfer.files;
    if (files.length > 0) {
        validateAndLoadVideo(files[0]);
    }
}

// Validate and load video
function validateAndLoadVideo(file) {
    // Check file type
    if (!file.type.startsWith('video/')) {
        showError('Please select a video file');
        return;
    }
    
    // Check file size (100MB limit)
    const maxSize = 100 * 1024 * 1024; // 100MB in bytes
    if (file.size > maxSize) {
        showError('File size exceeds 100MB limit. Please choose a smaller file.');
        return;
    }
    
    // Store file
    videoFile = file;
    
    // Show upload progress
    showUploadProgress();
    
    // Create blob URL for video preview
    const reader = new FileReader();
    reader.onload = (e) => {
        videoBlob = new Blob([e.target.result], { type: file.type });
        const videoUrl = URL.createObjectURL(videoBlob);
        
        // Set up video player
        elements.videoPlayer.src = videoUrl;
        elements.videoPlayer.onloadedmetadata = () => {
            videoDuration = elements.videoPlayer.duration;
            displayVideoInfo();
            hideUploadProgress();
            showVideoSection();
        };
        
        elements.videoPlayer.onerror = () => {
            showError('Failed to load video. Please ensure the file is a valid video format.');
            resetApp();
        };
    };
    
    reader.onprogress = (e) => {
        if (e.lengthComputable) {
            const percent = Math.round((e.loaded / e.total) * 100);
            updateUploadProgress(percent);
        }
    };
    
    reader.onerror = () => {
        showError('Failed to read video file');
        resetApp();
    };
    
    reader.readAsArrayBuffer(file);
}

// Progress handling
function showUploadProgress() {
    elements.uploadProgress.style.display = 'block';
    elements.uploadBox.style.display = 'none';
}

function hideUploadProgress() {
    elements.uploadProgress.style.display = 'none';
}

function updateUploadProgress(percent) {
    elements.progressFill.style.width = percent + '%';
    elements.progressPercent.textContent = percent;
}

// Display video information
function displayVideoInfo() {
    elements.videoName.textContent = videoFile.name;
    elements.videoDuration.textContent = formatDuration(videoDuration);
    elements.videoSize.textContent = formatFileSize(videoFile.size);
}

// Show video section
function showVideoSection() {
    elements.uploadSection.style.display = 'none';
    elements.videoSection.style.display = 'block';
}

// Main processing function
async function processVideo() {
    debugLog('=== Starting video processing ===');
    
    // Validate inputs
    const apiKey = elements.openaiKey.value.trim();
    if (!apiKey) {
        showError('Please enter your OpenAI API key');
        return;
    }
    debugLog(`API Key provided: ${apiKey.substring(0, 7)}...`);
    
    // Get clip parameters
    const clipDuration = parseInt(elements.clipDuration.value);
    const userRequest = elements.clipInstructions.value.trim();
    
    debugLog(`Clip duration requested: ${clipDuration} seconds`);
    debugLog(`User request: "${userRequest}"`);
    
    if (!userRequest) {
        showError('Please describe how you want your video clipped');
        return;
    }
    
    // Show processing section
    elements.videoSection.style.display = 'none';
    elements.processingSection.style.display = 'block';
    
    try {
        // Step 1: Load FFmpeg
        debugLog('Step 1: Loading FFmpeg...');
        setProcessingStep(1, 'active');
        updateProcessingMessage('Loading video processor...');
        
        ffmpeg = await loadFFmpeg((progress, message) => {
            debugLog(`FFmpeg loading: ${message}`);
            updateProcessingMessage(message);
        });
        
        debugLog('✓ FFmpeg loaded successfully');
        setProcessingStep(1, 'completed');
        
        // Step 2: Extract audio
        debugLog('Step 2: Extracting audio...');
        setProcessingStep(2, 'active');
        updateProcessingMessage('Extracting audio from video...');
        
        debugLog(`Video size: ${(videoBlob.size / 1024 / 1024).toFixed(2)} MB`);
        const audioBlob = await extractAudio(videoBlob);
        debugLog(`✓ Audio extracted, size: ${(audioBlob.size / 1024 / 1024).toFixed(2)} MB`);
        
        setProcessingStep(2, 'completed');
        
        // Step 3: Transcribe
        debugLog('Step 3: Transcribing with Whisper API...');
        setProcessingStep(3, 'active');
        updateProcessingMessage('Transcribing speech with Whisper...');
        
        transcriptData = await transcribeAudio(audioBlob, apiKey);
        
        if (!transcriptData || !transcriptData.words || transcriptData.words.length === 0) {
            debugLog('ERROR: No speech detected in transcript', 'error');
            throw new Error('No speech detected in the video. Please try a video with clear audio.');
        }
        
        debugLog(`✓ Transcription complete: ${transcriptData.words.length} words detected`);
        debugLog(`Transcript preview: "${transcriptData.text?.substring(0, 100)}..."`);
        
        setProcessingStep(3, 'completed');
        
        // Step 4: Analyze
        debugLog('Step 4: Analyzing with GPT-4...');
        setProcessingStep(4, 'active');
        updateProcessingMessage('Analyzing content with GPT-4...');
        
        clipBounds = await analyzeTranscript(transcriptData, userRequest, clipDuration, apiKey);
        debugLog(`✓ Analysis complete: clip from ${clipBounds.start_time}s to ${clipBounds.end_time}s`);
        debugLog(`Reasoning: ${clipBounds.reasoning}`);
        
        setProcessingStep(4, 'completed');
        
        // Step 5: Create clip with captions
        debugLog('Step 5: Creating final clip...');
        setProcessingStep(5, 'active');
        updateProcessingMessage('Extracting video segment...');
        
        // Extract the video segment
        const segmentDuration = clipBounds.end_time - clipBounds.start_time;
        debugLog(`Extracting segment: ${segmentDuration.toFixed(2)}s duration`);
        
        const segmentData = await extractVideoSegment(clipBounds.start_time, segmentDuration);
        debugLog(`✓ Segment extracted, size: ${segmentData.length} bytes`);
        
        updateProcessingMessage('Generating TikTok-style captions with AI...');
        debugLog('Generating caption segments...');
        
        // Generate caption segments using AI
        let captionSegments = await generateCaptionSegments(
            transcriptData.words, 
            clipBounds.start_time, 
            clipBounds.end_time,
            apiKey
        );
        debugLog(`✓ Generated ${captionSegments.length} caption segments`);
        
        // Validate and optimize caption timings
        debugLog('Validating caption timings...');
        captionSegments = validateCaptionTimings(captionSegments);
        captionSegments = optimizeCaptionSegments(captionSegments);
        
        updateProcessingMessage('Burning captions into video...');
        debugLog('Applying captions to video...');
        
        // Apply captions to the segment
        const outputBlob = await applyCaptionsToVideo(ffmpeg, segmentData, captionSegments);
        debugLog(`✓ Final video created, size: ${(outputBlob.size / 1024 / 1024).toFixed(2)} MB`);
        
        setProcessingStep(5, 'completed');
        
        // Create URL for result video
        const outputUrl = URL.createObjectURL(outputBlob);
        elements.resultVideo.src = outputUrl;
        
        // Display transcript segment
        const segmentTranscript = getTranscriptSegment(
            transcriptData, 
            clipBounds.start_time, 
            clipBounds.end_time
        );
        elements.transcriptText.textContent = segmentTranscript.text;
        
        // Show result section
        elements.processingSection.style.display = 'none';
        elements.resultSection.style.display = 'block';
        
    } catch (error) {
        debugLog(`ERROR in processing: ${error.message}`, 'error');
        debugLog(`Error stack: ${error.stack}`, 'error');
        
        // Determine which step failed
        let failedStep = 'Unknown';
        if (!ffmpeg) failedStep = 'FFmpeg Loading';
        else if (!transcriptData) failedStep = 'Transcription';
        else if (!clipBounds) failedStep = 'AI Analysis';
        else failedStep = 'Video Processing';
        
        debugLog(`Failed at step: ${failedStep}`, 'error');
        
        // Format error message for user
        const errorInfo = formatAnalysisError(error);
        let errorMessage = `Error at ${failedStep}: ${errorInfo.message || error.message}`;
        
        if (errorInfo.suggestion) {
            errorMessage += `\n\n${errorInfo.suggestion}`;
        }
        
        showError(errorMessage);
        
        // Reset to video section so user can try again
        elements.processingSection.style.display = 'none';
        elements.videoSection.style.display = 'block';
        
        // Reset processing steps
        for (let i = 1; i <= 5; i++) {
            setProcessingStep(i, '');
        }
        
        debugLog('=== Processing failed, ready to retry ===', 'warn');
    }
}

// Processing step management
function setProcessingStep(stepNumber, status) {
    const step = document.getElementById(`step${stepNumber}`);
    if (step) {
        step.classList.remove('active', 'completed');
        if (status) {
            step.classList.add(status);
        }
    }
}

function updateProcessingMessage(message) {
    const processingMessage = document.getElementById('processingMessage');
    if (processingMessage) {
        processingMessage.textContent = message;
    }
}

// Download video
function downloadVideo() {
    const videoUrl = elements.resultVideo.src;
    const a = document.createElement('a');
    a.href = videoUrl;
    a.download = `tiktok_clip_${Date.now()}.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

// Reset app
async function resetApp() {
    // Clear video data
    videoFile = null;
    videoBlob = null;
    videoDuration = 0;
    transcriptData = null;
    clipBounds = null;
    
    // Clean up FFmpeg filesystem
    if (ffmpeg) {
        await cleanupFFmpeg();
    }
    
    // Reset UI
    elements.videoInput.value = '';
    elements.uploadBox.style.display = 'block';
    elements.uploadSection.style.display = 'block';
    elements.videoSection.style.display = 'none';
    elements.processingSection.style.display = 'none';
    elements.resultSection.style.display = 'none';
    elements.clipInstructions.value = '';
    
    // Reset processing steps
    for (let i = 1; i <= 5; i++) {
        setProcessingStep(i, '');
    }
    
    // Clear video sources
    if (elements.videoPlayer.src) {
        URL.revokeObjectURL(elements.videoPlayer.src);
        elements.videoPlayer.src = '';
    }
    if (elements.resultVideo.src) {
        URL.revokeObjectURL(elements.resultVideo.src);
        elements.resultVideo.src = '';
    }
}

// Error handling
function showError(message) {
    alert(message);
    console.error('[Error]', message);
}

// Utility functions
function formatDuration(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatFileSize(bytes) {
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(1)} MB`;
}

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    debugLog('=== TikTok Clip Maker Starting ===');
    debugLog(`Debug mode: ${DEBUG_MODE ? 'ON' : 'OFF'}`);
    
    if (DEBUG_MODE) {
        debugLog('Debug panel enabled - add ?debug=true to URL to enable');
    }
    
    try {
        initializeApp();
        debugLog('✓ App initialized successfully');
        
        // Check for required dependencies
        if (!window.FFmpegWASM) {
            debugLog('WARNING: FFmpeg.wasm not loaded from CDN', 'warn');
        } else {
            debugLog('✓ FFmpeg.wasm library available');
        }
        
        if (!window.FFmpegUtil) {
            debugLog('WARNING: FFmpeg util not loaded from CDN', 'warn');
        } else {
            debugLog('✓ FFmpeg util library available');
        }
        
    } catch (error) {
        debugLog(`Failed to initialize app: ${error.message}`, 'error');
        showError('Failed to initialize application. Please refresh the page.');
    }
});