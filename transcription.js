// Whisper API integration for speech-to-text transcription

// Transcribe audio using OpenAI Whisper API
export async function transcribeAudio(audioBlob, apiKey) {
    if (!apiKey) {
        throw new Error('OpenAI API key is required for transcription');
    }
    
    // Prepare form data for Whisper API
    const formData = new FormData();
    formData.append('file', audioBlob, 'audio.mp3');
    formData.append('model', 'whisper-1');
    formData.append('response_format', 'verbose_json');
    formData.append('timestamp_granularities[]', 'word');
    
    console.log('[Whisper] Starting transcription...');
    console.log('[Whisper] Audio size:', (audioBlob.size / 1024 / 1024).toFixed(2), 'MB');
    
    try {
        const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`
            },
            body: formData
        });
        
        if (!response.ok) {
            const error = await response.text();
            throw new Error(`Transcription failed: ${error}`);
        }
        
        const data = await response.json();
        
        console.log('[Whisper] Transcription complete');
        console.log('[Whisper] Word count:', data.words?.length || 0);
        console.log('[Whisper] Duration:', data.duration, 'seconds');
        
        return processTranscriptionData(data);
        
    } catch (error) {
        console.error('[Whisper] Error:', error);
        throw error;
    }
}

// Process and validate transcription data
function processTranscriptionData(data) {
    // Ensure we have the required fields
    if (!data.text) {
        throw new Error('Transcription response missing text');
    }
    
    if (!data.words || !Array.isArray(data.words)) {
        console.warn('[Whisper] No word-level timestamps available');
        // Create approximate word timings if not provided
        data.words = createApproximateWordTimings(data.text, data.duration || 0);
    }
    
    // Clean and normalize word data
    data.words = data.words.map(word => ({
        word: word.word || word.text || '',
        start: parseFloat(word.start || 0),
        end: parseFloat(word.end || word.start + 0.5)
    }));
    
    // Sort words by start time
    data.words.sort((a, b) => a.start - b.start);
    
    return {
        text: data.text,
        words: data.words,
        duration: data.duration,
        language: data.language || 'en'
    };
}

// Create approximate word timings if not provided by API
function createApproximateWordTimings(text, duration) {
    const words = text.split(/\s+/);
    const avgWordDuration = duration / words.length;
    
    return words.map((word, index) => ({
        word: word,
        start: index * avgWordDuration,
        end: (index + 1) * avgWordDuration
    }));
}

// Get transcript segment for a time range
export function getTranscriptSegment(transcript, startTime, endTime) {
    if (!transcript || !transcript.words) {
        return { text: '', words: [] };
    }
    
    const segmentWords = transcript.words.filter(word => 
        word.start >= startTime && word.end <= endTime
    );
    
    const segmentText = segmentWords.map(w => w.word).join(' ');
    
    return {
        text: segmentText,
        words: segmentWords
    };
}

// Format transcript for display
export function formatTranscriptForDisplay(transcript, maxLength = 500) {
    if (!transcript || !transcript.text) {
        return '';
    }
    
    let text = transcript.text;
    
    if (text.length > maxLength) {
        text = text.substring(0, maxLength) + '...';
    }
    
    return text;
}

// Calculate transcript statistics
export function getTranscriptStats(transcript) {
    if (!transcript) {
        return {
            wordCount: 0,
            duration: 0,
            wordsPerMinute: 0
        };
    }
    
    const wordCount = transcript.words?.length || 0;
    const duration = transcript.duration || 0;
    const wordsPerMinute = duration > 0 ? Math.round((wordCount / duration) * 60) : 0;
    
    return {
        wordCount,
        duration,
        wordsPerMinute
    };
}