// GPT-4 integration for intelligent clip analysis

// Analyze transcript with GPT-4 to find best clip
export async function analyzeTranscript(transcript, userRequest, clipDuration, apiKey) {
    if (!apiKey) {
        throw new Error('OpenAI API key is required for analysis');
    }
    
    if (!transcript || !transcript.words || transcript.words.length === 0) {
        throw new Error('Valid transcript with word timings is required');
    }
    
    if (!userRequest || userRequest.trim() === '') {
        throw new Error('Clip instructions are required');
    }
    
    console.log('[GPT-4] Starting analysis...');
    console.log('[GPT-4] User request:', userRequest);
    console.log('[GPT-4] Target duration:', clipDuration, 'seconds');
    
    const systemPrompt = `You are a professional video editor AI that analyzes transcripts to find the best clip segments. 
You must identify segments that form complete thoughts and have natural speech boundaries.
Always return valid JSON that exactly matches the required format.`;
    
    const userPrompt = buildAnalysisPrompt(transcript, userRequest, clipDuration);
    
    try {
        const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: 'gpt-4-turbo-preview',
                messages: [
                    {
                        role: 'system',
                        content: systemPrompt
                    },
                    {
                        role: 'user',
                        content: userPrompt
                    }
                ],
                temperature: 0.3,
                max_tokens: 500,
                response_format: { type: "json_object" }
            })
        });
        
        if (!response.ok) {
            let errorMessage = 'GPT-4 API request failed';
            try {
                const errorData = await response.json();
                if (errorData.error?.message) {
                    errorMessage = errorData.error.message;
                }
            } catch (e) {
                errorMessage = `GPT-4 API error: ${response.status} ${response.statusText}`;
            }
            throw new Error(errorMessage);
        }
        
        const data = await response.json();
        
        if (!data.choices || !data.choices[0]?.message?.content) {
            throw new Error('Invalid response from GPT-4 API');
        }
        
        let analysis;
        try {
            analysis = JSON.parse(data.choices[0].message.content);
        } catch (parseError) {
            console.error('[GPT-4] Failed to parse response:', data.choices[0].message.content);
            throw new Error('GPT-4 returned invalid JSON format');
        }
        
        console.log('[GPT-4] Analysis complete');
        console.log('[GPT-4] Selected segment:', analysis.start_time, '-', analysis.end_time);
        
        return validateAndProcessAnalysis(analysis, transcript, clipDuration);
        
    } catch (error) {
        console.error('[GPT-4] Error:', error);
        
        // Re-throw with more context if needed
        if (error.message.includes('401')) {
            throw new Error('Invalid OpenAI API key. Please check your API key and try again.');
        } else if (error.message.includes('429')) {
            throw new Error('OpenAI API rate limit exceeded. Please wait a moment and try again.');
        } else if (error.message.includes('insufficient_quota')) {
            throw new Error('OpenAI API quota exceeded. Please check your billing status.');
        }
        
        throw error;
    }
}

// Build the analysis prompt
function buildAnalysisPrompt(transcript, userRequest, clipDuration) {
    // Create a condensed version of the transcript for the prompt
    const condensedWords = transcript.words.map(w => ({
        w: w.word,
        s: w.start.toFixed(2),
        e: w.end.toFixed(2)
    }));
    
    return `Analyze this transcript to find the best clip segment.

TRANSCRIPT WITH TIMESTAMPS:
${JSON.stringify(condensedWords)}

TASK: ${userRequest}

REQUIREMENTS:
- Target duration: ${clipDuration} seconds (acceptable range: ${clipDuration - 5} to ${clipDuration + 5} seconds)
- The segment must form a complete thought or scene
- Start and end at natural speech boundaries (not mid-word or mid-sentence)
- Choose the segment that BEST matches the user's request

IMPORTANT: Return ONLY a JSON object with this EXACT structure:
{
  "start_time": <number in seconds>,
  "end_time": <number in seconds>,
  "start_word_index": <integer index in words array>,
  "end_word_index": <integer index in words array>,
  "reasoning": "<brief explanation of why this segment was chosen>",
  "confidence": <number 0-1 indicating confidence in the selection>
}`;
}

// Validate and process the analysis result
function validateAndProcessAnalysis(analysis, transcript, targetDuration) {
    // Validate required fields
    const requiredFields = ['start_time', 'end_time', 'start_word_index', 'end_word_index'];
    for (const field of requiredFields) {
        if (analysis[field] === undefined || analysis[field] === null) {
            throw new Error(`GPT-4 analysis missing required field: ${field}`);
        }
    }
    
    // Ensure times are valid numbers
    analysis.start_time = parseFloat(analysis.start_time);
    analysis.end_time = parseFloat(analysis.end_time);
    
    if (isNaN(analysis.start_time) || isNaN(analysis.end_time)) {
        throw new Error('GPT-4 returned invalid time values');
    }
    
    // Ensure start_time is not negative
    analysis.start_time = Math.max(0, analysis.start_time);
    
    // Validate duration
    const duration = analysis.end_time - analysis.start_time;
    if (duration <= 0) {
        throw new Error('Invalid clip duration: end time must be after start time');
    }
    
    if (duration < 1) {
        throw new Error('Clip duration too short (minimum 1 second)');
    }
    
    // Warn if duration is significantly off target
    const durationDiff = Math.abs(duration - targetDuration);
    if (durationDiff > 10) {
        console.warn(`[GPT-4] Clip duration (${duration.toFixed(1)}s) differs from target (${targetDuration}s) by ${durationDiff.toFixed(1)}s`);
    }
    
    // Validate word indices
    const wordCount = transcript.words.length;
    
    if (!Number.isInteger(analysis.start_word_index) || !Number.isInteger(analysis.end_word_index)) {
        throw new Error('GPT-4 returned invalid word indices');
    }
    
    if (analysis.start_word_index < 0 || analysis.start_word_index >= wordCount) {
        throw new Error(`Invalid start_word_index: ${analysis.start_word_index} (word count: ${wordCount})`);
    }
    
    if (analysis.end_word_index < 0 || analysis.end_word_index >= wordCount) {
        throw new Error(`Invalid end_word_index: ${analysis.end_word_index} (word count: ${wordCount})`);
    }
    
    if (analysis.end_word_index < analysis.start_word_index) {
        throw new Error('end_word_index must be greater than or equal to start_word_index');
    }
    
    // Add calculated duration
    analysis.duration = duration;
    
    // Add default confidence if not provided
    if (typeof analysis.confidence !== 'number') {
        analysis.confidence = 0.8;
    } else {
        analysis.confidence = Math.max(0, Math.min(1, analysis.confidence));
    }
    
    // Add default reasoning if not provided
    if (!analysis.reasoning) {
        analysis.reasoning = 'Segment selected based on user criteria';
    }
    
    return analysis;
}

// Format error message for user display
export function formatAnalysisError(error) {
    const errorMessage = error.message || 'Unknown error occurred';
    
    // Add helpful suggestions based on error type
    let suggestion = '';
    
    if (errorMessage.includes('API key')) {
        suggestion = 'Please ensure your OpenAI API key is valid and has sufficient credits.';
    } else if (errorMessage.includes('rate limit')) {
        suggestion = 'Please wait a few seconds and try again.';
    } else if (errorMessage.includes('transcript')) {
        suggestion = 'The video may not have clear speech. Try a different video.';
    } else if (errorMessage.includes('JSON')) {
        suggestion = 'The AI response was malformed. Please try again.';
    }
    
    return {
        message: errorMessage,
        suggestion: suggestion
    };
}