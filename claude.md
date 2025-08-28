I want to create a very simple webapp that takes an  mp4 as input and automatically transcribes the voice of the video into text. Then an AI runs a sentiment and intelligent analysis on the video/transcript to clip the video at a location that aligns with a users initial prompt.
prompts could be:
"clip the key lesson of the video"
"clip the most emotive part of the video"
I want the video to have captions/subtitles added to it also that are synced to the text. 

I want to use openai's whisper algorithm. I also want to use ffmpeg.wasm for video clipping. 

There should be a frontend that allows the user to upload a video and specify how long the desired clip is. 

Browser should handle files up to 100MB.
Subtitles should look like TikTok-style captions: bold, centered, one word at a time with emphasis.

## DETAILED IMPLEMENTATION PLAN V2

### Architecture Overview
- **Client-side only** web application (no backend server needed for MVP)
- All video processing happens in the browser using ffmpeg.wasm
- OpenAI API calls made directly from frontend (user provides their own API key)
- Single-page application with vanilla JavaScript
- Handle files up to 100MB in browser memory

### Technical Flow

#### 1. Video Upload & Initial Processing
- Accept video files up to 100MB (validate file size client-side)
- Store video in browser memory as Blob/ArrayBuffer
- Display video preview with native HTML5 video player
- Extract metadata: duration, resolution, frame rate, file size
- Show upload progress for large files

#### 2. Audio Extraction for Transcription
- Use ffmpeg.wasm to extract and compress audio
- Target output: MP3 format, 64kbps (reduces file size ~90%)
- For 100MB video → ~10MB audio → ~3-5MB compressed
- Command: `ffmpeg -i input.mp4 -vn -acodec mp3 -ab 64k audio.mp3`
- If still > 25MB (Whisper limit), extract first 10 minutes only

#### 3. Transcription with Whisper API
- Send compressed audio to OpenAI Whisper API
- Request verbose JSON format with word-level timestamps
- API call structure:
  ```javascript
  const formData = new FormData();
  formData.append('file', audioBlob, 'audio.mp3');
  formData.append('model', 'whisper-1');
  formData.append('response_format', 'verbose_json');
  formData.append('timestamp_granularities[]', 'word');
  ```
- Response includes individual word timings for precise caption sync

#### 4. Intelligent Clip Analysis with GPT-4
- Send full transcript with timestamps to GPT-4
- Enhanced prompt template:
  ```
  Transcript with word timestamps:
  [formatted transcript]
  
  User request: "[user's clip type]"
  Desired duration: [X] seconds
  
  Find the EXACT segment that best matches the request.
  Consider:
  - Semantic completeness (full thoughts/sentences)
  - Emotional peaks or key insights
  - Natural speech boundaries
  
  Return JSON:
  {
    "start_time": float (seconds),
    "end_time": float (seconds),
    "start_word_index": int,
    "end_word_index": int,
    "reasoning": "explanation"
  }
  ```

#### 5. Video Clipping Strategy
- Extract selected segment using precise timestamps
- Use keyframe seeking for accuracy: `-ss [time] -i input.mp4`
- Maintain quality with smart encoding:
  ```bash
  ffmpeg -ss START -i input.mp4 -t DURATION \
    -c:v libx264 -crf 23 -preset fast \
    -c:a aac -b:a 128k \
    temp_clip.mp4
  ```

#### 6. TikTok-Style Caption Generation

**Caption Characteristics:**
- **2-3 words at a time** (occasionally 4-5 for phrases)
- **Bold, high contrast** text
- **Centered positioning**
- **Yellow/white text** with black stroke
- **Appears in sync** with speech
- **All caps** for emphasis

**Implementation Approach:**
1. Group transcribed words into display segments:
   - Single impactful words displayed alone
   - Short phrases (the, of, a) grouped together
   - Emphasize key words with color changes

2. FFmpeg filter complex for TikTok-style captions:
   ```bash
   ffmpeg -i clip.mp4 -filter_complex "
   [0:v]drawtext=text='WORD1':
     fontfile=Arial-Bold.ttf:
     fontsize=72:
     fontcolor=yellow:
     bordercolor=black:
     borderw=4:
     x=(w-text_w)/2:
     y=(h-text_h)/2:
     enable='between(t,0.0,0.5)',
   drawtext=text='WORD2':
     fontfile=Arial-Bold.ttf:
     fontsize=72:
     fontcolor=white:
     bordercolor=black:
     borderw=4:
     x=(w-text_w)/2:
     y=(h-text_h)/2:
     enable='between(t,0.5,1.0)'
   [v]" -map "[v]" -map 0:a output.mp4
   ```

3. Dynamic caption styling:
   - Emphasized words: Larger size, yellow color
   - Regular words: Standard size, white color
   - Background: Semi-transparent black box for readability

#### 7. Caption Timing Algorithm

```javascript
function generateCaptionSegments(words, clipStart, clipEnd) {
  const segments = [];
  let currentSegment = null;
  
  for (const word of words) {
    // Skip words outside clip range
    if (word.end < clipStart || word.start > clipEnd) continue;
    
    // Adjust timestamps relative to clip
    const relativeStart = Math.max(0, word.start - clipStart);
    const relativeEnd = Math.min(clipEnd - clipStart, word.end - clipStart);
    
    // Decision logic for grouping
    if (shouldStartNewSegment(word, currentSegment)) {
      if (currentSegment) segments.push(currentSegment);
      currentSegment = {
        text: word.word.toUpperCase(),
        start: relativeStart,
        end: relativeEnd,
        emphasis: isEmphasisWord(word.word)
      };
    } else {
      // Append to current segment
      currentSegment.text += ' ' + word.word.toUpperCase();
      currentSegment.end = relativeEnd;
    }
  }
  
  return segments;
}

function shouldStartNewSegment(word, currentSegment) {
  // Start new segment for:
  // - First word
  // - After punctuation
  // - Long words
  // - After 3 words max
  if (!currentSegment) return true;
  if (word.word.length > 6) return true;
  if (currentSegment.text.split(' ').length >= 3) return true;
  return false;
}
```

#### 8. Final Processing Pipeline

Complete pipeline combining all operations:

```javascript
async function processVideo(videoFile, clipParams) {
  // Step 1: Load FFmpeg
  const ffmpeg = await loadFFmpeg();
  
  // Step 2: Extract audio
  const audioData = await extractAudio(ffmpeg, videoFile);
  
  // Step 3: Transcribe
  const transcript = await transcribeAudio(audioData);
  
  // Step 4: Analyze for best clip
  const clipBounds = await analyzeWithGPT4(transcript, clipParams);
  
  // Step 5: Generate caption segments
  const captions = generateCaptionSegments(
    transcript.words,
    clipBounds.start,
    clipBounds.end
  );
  
  // Step 6: Build FFmpeg filter command
  const filterComplex = buildTikTokFilterComplex(captions);
  
  // Step 7: Process video with clips and captions
  const outputBlob = await ffmpeg.run(
    '-ss', clipBounds.start,
    '-i', 'input.mp4',
    '-t', clipBounds.duration,
    '-filter_complex', filterComplex,
    '-preset', 'fast',
    'output.mp4'
  );
  
  return outputBlob;
}
```

### UI/UX Design

#### Interface Components

1. **Upload Section**
   - Large drop zone with animated hover state
   - File size indicator (X MB / 100 MB limit)
   - Upload progress bar for large files
   - Cancel upload button

2. **Video Preview**
   - Native HTML5 player
   - Timeline scrubber
   - Current time / total duration
   - Play/pause controls

3. **Configuration Panel**
   ```
   ┌─────────────────────────────┐
   │ OpenAI API Key              │
   │ [___________________] 🔒    │
   │                             │
   │ What to clip:               │
   │ ○ Key lesson               │
   │ ○ Most emotive moment      │
   │ ○ Funniest part            │
   │ ○ Custom: [__________]      │
   │                             │
   │ Clip Duration: [30] seconds │
   │ ───────●───────────         │
   │     5      30      60       │
   │                             │
   │ [Generate TikTok Clip] 🎬   │
   └─────────────────────────────┘
   ```

4. **Processing Status**
   - Multi-step progress indicator:
     - [ ] Extracting audio...
     - [ ] Transcribing speech...
     - [ ] Analyzing content...
     - [ ] Creating clip...
     - [ ] Adding captions...
   - Estimated time remaining
   - Current operation description

5. **Result Section**
   - Preview player with TikTok-style captions
   - Download button (MP4 format)
   - Share options placeholder
   - "Create another" button

### Memory & Performance Optimization

#### For 100MB Files:
1. **Streaming Processing**
   - Don't load entire file into memory at once
   - Use Blob slicing for chunks if needed
   - Release references after processing

2. **FFmpeg Memory Settings**
   ```javascript
   const ffmpeg = createFFmpeg({
     log: false,
     mainName: 'main',
     corePath: '...',
     wasmPath: '...',
     workerPath: '...',
     // Allocate sufficient memory
     totalMemory: 256 * 1024 * 1024  // 256MB
   });
   ```

3. **Progressive Loading**
   - Load FFmpeg only when user clicks process
   - Show loading state during WASM initialization
   - Cache FFmpeg instance for subsequent uses

4. **Cleanup Strategy**
   ```javascript
   function cleanup() {
     // Release video blob
     URL.revokeObjectURL(videoUrl);
     // Clear FFmpeg FS
     ffmpeg.FS('unlink', 'input.mp4');
     ffmpeg.FS('unlink', 'output.mp4');
     // Clear audio buffer
     audioBuffer = null;
   }
   ```

### Error Handling & Edge Cases

1. **File Size Issues**
   - Alert if file > 100MB before upload
   - Compress video if possible
   - Suggest shorter clips for large files

2. **API Failures**
   - Retry logic with exponential backoff
   - Clear error messages
   - Fallback to basic clipping without AI

3. **Browser Compatibility**
   - Check for FFmpeg.wasm support
   - Verify sufficient memory available
   - WebAssembly feature detection

4. **Caption Edge Cases**
   - Handle overlapping timestamps
   - Deal with silence/no speech sections
   - Limit caption length to prevent overflow

### File Structure
```
/
├── index.html           # Main HTML structure
├── styles.css          # TikTok-inspired styling
├── app.js              # Main application logic
├── ffmpeg-helper.js    # FFmpeg.wasm utilities
├── api-client.js       # OpenAI API integration
├── caption-generator.js # TikTok caption logic
├── assets/
│   ├── fonts/          # Bold fonts for captions
│   └── icons/          # UI icons
└── README.md           # Setup instructions
```

### Development Phases

**Phase 1: Foundation (Day 1)**
- HTML structure with all UI elements
- CSS styling (TikTok-inspired design)
- Video upload and preview
- Basic ffmpeg.wasm integration test

**Phase 2: Audio & Transcription (Day 2)**
- Audio extraction pipeline
- Whisper API integration
- Display raw transcript
- Handle 100MB files

**Phase 3: AI Analysis (Day 3)**
- GPT-4 prompt engineering
- Clip boundary detection
- Test various content types

**Phase 4: TikTok Captions (Day 4-5)**
- Word-by-word caption algorithm
- FFmpeg filter complex generation
- Style matching TikTok aesthetic
- Timing synchronization

**Phase 5: Integration & Polish (Day 6)**
- Complete pipeline integration
- Progress indicators
- Error handling
- Performance optimization
- Testing with various videos

### MVP Success Criteria

1. ✅ Accepts videos up to 100MB
2. ✅ Accurate transcription via Whisper
3. ✅ Intelligent clip selection via GPT-4
4. ✅ TikTok-style captions (one word, bold, centered)
5. ✅ Smooth playback with burned-in captions
6. ✅ Download final clip
7. ✅ Works in modern browsers (Chrome, Firefox, Safari)
8. ✅ No backend required (fully client-side)