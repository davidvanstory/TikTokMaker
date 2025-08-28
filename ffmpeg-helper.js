// FFmpeg.wasm utilities for video processing

let ffmpeg = null;
let ffmpegLoaded = false;

// Load FFmpeg.wasm instance
export async function loadFFmpeg() {
    if (ffmpegLoaded && ffmpeg) return ffmpeg;
    
    // Access the global FFmpeg from the UMD build
    const { FFmpeg } = window.FFmpegWASM;
    
    ffmpeg = new FFmpeg();
    
    // Set up event listeners for progress and logs
    ffmpeg.on('log', ({ message }) => {
        console.log('[FFmpeg]', message);
    });
    
    ffmpeg.on('progress', ({ progress, time }) => {
        console.log(`[FFmpeg] Progress: ${(progress * 100).toFixed(2)}%`);
    });
    
    // Load the FFmpeg core
    const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
    
    await ffmpeg.load({
        coreURL: `${baseURL}/ffmpeg-core.js`,
        wasmURL: `${baseURL}/ffmpeg-core.wasm`,
    });
    
    ffmpegLoaded = true;
    console.log('[FFmpeg] Loaded successfully');
    return ffmpeg;
}

// Extract audio from video file
export async function extractAudio(videoData, maxDuration = 600) {
    const ffmpegInstance = await loadFFmpeg();
    const { fetchFile } = window.FFmpegUtil;
    
    try {
        // Write video to FFmpeg filesystem
        await ffmpegInstance.writeFile('input.mp4', await fetchFile(videoData));
        console.log('[FFmpeg] Video file written to virtual FS');
        
        // Build FFmpeg command for audio extraction
        const args = [
            '-i', 'input.mp4',
            '-vn',                    // No video
            '-acodec', 'mp3',         // MP3 codec
            '-ab', '64k',             // Bitrate for compression
            '-ar', '16000',           // Sample rate for speech
        ];
        
        // Add duration limit if specified
        if (maxDuration) {
            args.push('-t', maxDuration.toString());
        }
        
        args.push('audio.mp3');
        
        console.log('[FFmpeg] Executing audio extraction:', args.join(' '));
        await ffmpegInstance.exec(args);
        
        // Read the audio file
        const audioData = await ffmpegInstance.readFile('audio.mp3');
        console.log('[FFmpeg] Audio extracted, size:', audioData.length);
        
        // Clean up input file to save memory
        try {
            await ffmpegInstance.deleteFile('audio.mp3');
        } catch (e) {
            // File might not exist, ignore
        }
        
        // Create blob for audio
        const audioBlob = new Blob([audioData], { type: 'audio/mp3' });
        
        // Check size (Whisper API limit is 25MB)
        if (audioBlob.size > 25 * 1024 * 1024 && !maxDuration) {
            console.warn('[FFmpeg] Audio file too large, truncating to 10 minutes');
            // Recursive call with duration limit
            return extractAudio(videoData, 600);
        }
        
        return audioBlob;
    } catch (error) {
        console.error('[FFmpeg] Audio extraction error:', error);
        throw new Error(`Failed to extract audio: ${error.message}`);
    }
}

// Extract video segment
export async function extractVideoSegment(startTime, duration) {
    const ffmpegInstance = await loadFFmpeg();
    
    try {
        console.log(`[FFmpeg] Extracting segment: start=${startTime}s, duration=${duration}s`);
        
        // Extract segment with keyframe seeking for accuracy
        await ffmpegInstance.exec([
            '-ss', startTime.toString(),
            '-i', 'input.mp4',
            '-t', duration.toString(),
            '-c', 'copy',              // Copy codecs for speed
            '-avoid_negative_ts', 'make_zero',
            'segment.mp4'
        ]);
        
        // Read the segment
        const segmentData = await ffmpegInstance.readFile('segment.mp4');
        console.log('[FFmpeg] Segment extracted, size:', segmentData.length);
        
        // Clean up segment file
        try {
            await ffmpegInstance.deleteFile('segment.mp4');
        } catch (e) {
            // Ignore if doesn't exist
        }
        
        return new Uint8Array(segmentData);
    } catch (error) {
        console.error('[FFmpeg] Segment extraction error:', error);
        throw new Error(`Failed to extract segment: ${error.message}`);
    }
}

// Clean up FFmpeg filesystem
export async function cleanupFFmpeg() {
    if (!ffmpeg) return;
    
    const filesToDelete = [
        'input.mp4',
        'audio.mp3',
        'segment.mp4',
        'output.mp4'
    ];
    
    for (const file of filesToDelete) {
        try {
            await ffmpeg.deleteFile(file);
            console.log(`[FFmpeg] Deleted ${file}`);
        } catch (e) {
            // File might not exist, ignore
        }
    }
    
    console.log('[FFmpeg] Filesystem cleaned');
}

// Write video data to FFmpeg filesystem (helper for other modules)
export async function writeVideoToFFmpeg(videoData) {
    const ffmpegInstance = await loadFFmpeg();
    const { fetchFile } = window.FFmpegUtil;
    
    try {
        await ffmpegInstance.writeFile('input.mp4', await fetchFile(videoData));
        console.log('[FFmpeg] Video written to filesystem');
        return true;
    } catch (error) {
        console.error('[FFmpeg] Error writing video:', error);
        throw new Error(`Failed to write video: ${error.message}`);
    }
}

// Check if FFmpeg is loaded
export function isFFmpegLoaded() {
    return ffmpegLoaded && ffmpeg !== null;
}

// Get FFmpeg instance (for advanced usage)
export function getFFmpegInstance() {
    if (!ffmpegLoaded || !ffmpeg) {
        throw new Error('FFmpeg not loaded. Call loadFFmpeg() first.');
    }
    return ffmpeg;
}