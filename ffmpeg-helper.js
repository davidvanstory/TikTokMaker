// FFmpeg.wasm utilities for video processing

let ffmpeg = null;
let ffmpegLoaded = false;

// Load FFmpeg.wasm instance
export async function loadFFmpeg() {
    if (ffmpegLoaded) return ffmpeg;
    
    const { FFmpeg } = window.FFmpegWASM;
    
    ffmpeg = new FFmpeg();
    
    ffmpeg.on('log', ({ message }) => {
        console.log('[FFmpeg]', message);
    });
    
    ffmpeg.on('progress', ({ progress, time }) => {
        console.log(`[FFmpeg] Progress: ${(progress * 100).toFixed(2)}%`);
    });
    
    await ffmpeg.load({
        coreURL: 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.js',
        wasmURL: 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.wasm'
    });
    
    ffmpegLoaded = true;
    return ffmpeg;
}

// Extract audio from video file
export async function extractAudio(videoData, maxDuration = 600) {
    const ffmpeg = await loadFFmpeg();
    const { fetchFile } = window.FFmpegUtil;
    
    // Write video to FFmpeg filesystem
    await ffmpeg.writeFile('input.mp4', await fetchFile(videoData));
    
    // Extract and compress audio
    const args = [
        '-i', 'input.mp4',
        '-vn',                    // No video
        '-acodec', 'mp3',         // MP3 codec
        '-ab', '64k',             // Bitrate for compression
        '-ar', '16000',           // Sample rate for speech
    ];
    
    // Add duration limit if needed
    if (maxDuration) {
        args.push('-t', maxDuration.toString());
    }
    
    args.push('audio.mp3');
    
    await ffmpeg.exec(args);
    
    // Read the audio file
    const audioData = await ffmpeg.readFile('audio.mp3');
    
    // Create blob for audio
    const audioBlob = new Blob([audioData.buffer], { type: 'audio/mp3' });
    
    // Check size (Whisper API limit is 25MB)
    if (audioBlob.size > 25 * 1024 * 1024 && !maxDuration) {
        console.warn('Audio file too large, truncating to 10 minutes');
        // Recursive call with duration limit
        return extractAudio(videoData, 600);
    }
    
    return audioBlob;
}

// Extract video segment
export async function extractVideoSegment(startTime, duration) {
    const ffmpeg = await loadFFmpeg();
    
    // Extract segment with keyframe seeking for accuracy
    await ffmpeg.exec([
        '-ss', startTime.toString(),
        '-i', 'input.mp4',
        '-t', duration.toString(),
        '-c', 'copy',              // Copy codecs for speed
        '-avoid_negative_ts', 'make_zero',
        'segment.mp4'
    ]);
    
    // Read the segment
    const segmentData = await ffmpeg.readFile('segment.mp4');
    return new Uint8Array(segmentData.buffer);
}

// Clean up FFmpeg filesystem
export async function cleanupFFmpeg() {
    if (!ffmpeg) return;
    
    const filesToDelete = [
        'input.mp4',
        'audio.mp3',
        'segment.mp4',
        'output.mp4',
        'caption.ass'
    ];
    
    for (const file of filesToDelete) {
        try {
            await ffmpeg.deleteFile(file);
        } catch (e) {
            // File might not exist
        }
    }
}

// Get video metadata
export async function getVideoMetadata(videoData) {
    const ffmpeg = await loadFFmpeg();
    const { fetchFile } = window.FFmpegUtil;
    
    // Write video temporarily
    await ffmpeg.writeFile('temp.mp4', await fetchFile(videoData));
    
    // Use ffprobe-like command to get info
    // Note: FFmpeg.wasm doesn't have ffprobe, so we'll extract a frame instead
    try {
        await ffmpeg.exec([
            '-i', 'temp.mp4',
            '-vframes', '1',
            '-f', 'null',
            '-'
        ]);
    } catch (e) {
        // Expected to fail but logs will contain metadata
    }
    
    // Clean up
    await ffmpeg.deleteFile('temp.mp4');
    
    // Return basic info (actual metadata parsing would need log parsing)
    return {
        duration: null, // Will be set from video element
        format: 'mp4'
    };
}