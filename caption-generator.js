// TikTok-style caption generation and burning with AI-powered segmentation

// Use GPT-4 to intelligently segment captions
export async function generateCaptionSegments(words, clipStart, clipEnd, apiKey) {
    if (!words || words.length === 0) {
        console.warn('[Captions] No words provided for caption generation');
        return [];
    }
    
    if (!apiKey) {
        throw new Error('OpenAI API key is required for caption generation');
    }
    
    console.log(`[Captions] Generating AI-powered segments for ${words.length} words`);
    console.log(`[Captions] Clip range: ${clipStart} - ${clipEnd} seconds`);
    
    // Filter words within clip range
    const clipWords = words.filter(word => 
        word.end >= clipStart && word.start <= clipEnd
    ).map(word => ({
        word: word.word,
        start: Math.max(0, word.start - clipStart),
        end: Math.min(clipEnd - clipStart, word.end - clipStart)
    }));
    
    if (clipWords.length === 0) {
        console.warn('[Captions] No words found in clip range');
        return [];
    }
    
    try {
        // Use AI to determine optimal segmentation
        const segments = await getAISegmentation(clipWords, apiKey);
        
        console.log(`[Captions] AI generated ${segments.length} caption segments`);
        
        return segments;
        
    } catch (error) {
        console.error('[Captions] AI segmentation failed, using fallback:', error);
        // Fallback to simple time-based segmentation if AI fails
        return createSimpleSegmentation(clipWords);
    }
}

// Get AI-powered caption segmentation
async function getAISegmentation(words, apiKey) {
    const systemPrompt = `You are an expert at creating TikTok-style video captions. 
Your task is to group words into caption segments that appear on screen one at a time.
Each segment should be 2-4 words that form natural phrases.
Emphasize important, emotional, or impactful words.`;

    const userPrompt = `Group these transcribed words into TikTok-style caption segments.

WORDS WITH TIMINGS:
${JSON.stringify(words)}

RULES:
1. Each segment should be 2-4 words (occasionally 1 word for impact, or 5 for complete phrases)
2. Group words that naturally flow together (articles with nouns, verbs with objects, etc.)
3. Mark segments with "emphasis: true" for:
   - Key concepts or important words
   - Emotional or impactful words
   - Action words or strong verbs
   - Numbers, statistics, or specific facts
4. Keep natural speech rhythm and phrasing
5. Break at natural pause points or punctuation

Return a JSON array of segments:
[
  {
    "text": "THE WORDS HERE",
    "words": ["the", "words", "here"],
    "start": <first word start time>,
    "end": <last word end time>,
    "emphasis": <true/false>
  }
]`;

    try {
        const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: 'gpt-3.5-turbo', // Using 3.5 for speed since this is simpler task
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userPrompt }
                ],
                temperature: 0.3,
                max_tokens: 2000,
                response_format: { type: "json_object" }
            })
        });

        if (!response.ok) {
            throw new Error(`AI segmentation API error: ${response.status}`);
        }

        const data = await response.json();
        const result = JSON.parse(data.choices[0].message.content);
        
        // Validate and format the segments
        const segments = Array.isArray(result) ? result : result.segments;
        
        if (!Array.isArray(segments)) {
            throw new Error('AI returned invalid segment format');
        }
        
        // Process and validate each segment
        return segments.map(segment => ({
            text: segment.text.toUpperCase(),
            words: segment.words,
            start: parseFloat(segment.start),
            end: parseFloat(segment.end),
            emphasis: Boolean(segment.emphasis)
        }));
        
    } catch (error) {
        console.error('[Captions] AI segmentation error:', error);
        throw error;
    }
}

// Simple fallback segmentation (time-based grouping)
function createSimpleSegmentation(words) {
    const segments = [];
    let currentSegment = null;
    const wordsPerSegment = 3;
    
    for (let i = 0; i < words.length; i++) {
        const word = words[i];
        
        if (!currentSegment || currentSegment.words.length >= wordsPerSegment) {
            if (currentSegment) {
                segments.push(currentSegment);
            }
            
            currentSegment = {
                text: word.word.toUpperCase(),
                words: [word.word],
                start: word.start,
                end: word.end,
                emphasis: false // Simple segmentation doesn't determine emphasis
            };
        } else {
            currentSegment.text += ' ' + word.word.toUpperCase();
            currentSegment.words.push(word.word);
            currentSegment.end = word.end;
        }
    }
    
    if (currentSegment) {
        segments.push(currentSegment);
    }
    
    return segments;
}

// Build FFmpeg filter complex for TikTok-style captions
export function buildTikTokFilterComplex(segments) {
    if (!segments || segments.length === 0) {
        console.warn('[Captions] No segments provided for filter generation');
        return '';
    }
    
    console.log(`[Captions] Building filter complex for ${segments.length} segments`);
    
    const filterParts = [];
    
    segments.forEach((segment, index) => {
        // Escape special characters for FFmpeg
        const escapedText = escapeTextForFFmpeg(segment.text);
        
        // Determine styling based on emphasis
        const fontColor = segment.emphasis ? 'yellow' : 'white';
        const fontSize = segment.emphasis ? 80 : 72;
        
        // Build drawtext filter for this segment
        // Not specifying fontfile to use system default font (cross-platform)
        const filter = 
            `drawtext=` +
            `text='${escapedText}':` +
            `fontsize=${fontSize}:` +
            `fontcolor=${fontColor}:` +
            `bordercolor=black:` +
            `borderw=4:` +
            `x=(w-text_w)/2:` +
            `y=(h-text_h)/2:` +
            `enable='between(t,${segment.start.toFixed(3)},${segment.end.toFixed(3)})'`;
        
        filterParts.push(filter);
    });
    
    // Join all filters with commas
    return filterParts.join(',');
}

// Escape text for FFmpeg filter
function escapeTextForFFmpeg(text) {
    // FFmpeg requires specific escaping for filter text
    return text
        .replace(/\\/g, '\\\\')  // Escape backslashes first
        .replace(/'/g, "\\'")     // Escape single quotes
        .replace(/:/g, '\\:')     // Escape colons
        .replace(/\n/g, '')       // Remove newlines
        .replace(/\r/g, '');      // Remove carriage returns
}

// Apply captions to video using FFmpeg
export async function applyCaptionsToVideo(ffmpeg, segmentData, captionSegments) {
    const filterComplex = buildTikTokFilterComplex(captionSegments);
    
    if (!filterComplex) {
        throw new Error('Failed to generate caption filters');
    }
    
    if (!ffmpeg) {
        throw new Error('FFmpeg instance is required to apply captions');
    }
    
    if (!segmentData) {
        throw new Error('Video segment data is required');
    }
    
    console.log('[Captions] Applying captions to video segment');
    
    try {
        // Write the segment data
        await ffmpeg.writeFile('segment.mp4', segmentData);
        console.log('[Captions] Segment written to FFmpeg filesystem');
        
        // Apply captions with FFmpeg
        const args = [
            '-i', 'segment.mp4',
            '-vf', filterComplex,
            '-c:v', 'libx264',
            '-preset', 'fast',
            '-crf', '23',
            '-c:a', 'aac',
            '-b:a', '128k',
            '-movflags', '+faststart',  // Optimize for web playback
            'output.mp4'
        ];
        
        console.log('[Captions] Executing FFmpeg with caption filters');
        await ffmpeg.exec(args);
        
        // Read the output file
        const outputData = await ffmpeg.readFile('output.mp4');
        
        if (!outputData || outputData.length === 0) {
            throw new Error('FFmpeg produced empty output');
        }
        
        console.log('[Captions] Captions applied successfully, output size:', outputData.length);
        
        // Clean up temporary files
        await ffmpeg.deleteFile('segment.mp4');
        await ffmpeg.deleteFile('output.mp4');
        
        return new Blob([outputData], { type: 'video/mp4' });
        
    } catch (error) {
        console.error('[Captions] Error applying captions:', error);
        throw new Error(`Failed to apply captions: ${error.message}`);
    }
}

// Create subtitles file (SRT format) as alternative/backup
export function createSRTFile(segments) {
    let srtContent = '';
    
    segments.forEach((segment, index) => {
        const startTime = formatSRTTime(segment.start);
        const endTime = formatSRTTime(segment.end);
        
        srtContent += `${index + 1}\n`;
        srtContent += `${startTime} --> ${endTime}\n`;
        srtContent += `${segment.text}\n\n`;
    });
    
    return srtContent;
}

// Format time for SRT format (00:00:00,000)
function formatSRTTime(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 1000);
    
    return `${pad(hours)}:${pad(minutes)}:${pad(secs)},${pad(ms, 3)}`;
}

// Pad numbers with zeros
function pad(num, size = 2) {
    return num.toString().padStart(size, '0');
}

// Validate caption timing to avoid overlaps
export function validateCaptionTimings(segments) {
    for (let i = 0; i < segments.length - 1; i++) {
        const current = segments[i];
        const next = segments[i + 1];
        
        if (current.end > next.start) {
            console.warn(`[Captions] Overlap detected between segments ${i} and ${i + 1}`);
            // Adjust timing to prevent overlap
            current.end = next.start - 0.01;
        }
    }
    
    return segments;
}

// Optimize segments for better visual flow
export function optimizeCaptionSegments(segments) {
    // Remove very short gaps between segments for smoother flow
    const optimized = [];
    
    for (let i = 0; i < segments.length; i++) {
        const segment = { ...segments[i] };
        
        if (i > 0) {
            const prevSegment = optimized[optimized.length - 1];
            const gap = segment.start - prevSegment.end;
            
            // If gap is very small (< 0.1s), extend previous segment
            if (gap < 0.1 && gap > 0) {
                prevSegment.end = segment.start - 0.01;
            }
        }
        
        optimized.push(segment);
    }
    
    return optimized;
}