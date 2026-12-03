import React, { useRef, useEffect, useState, useCallback } from 'react';
import { RealtimeSession } from '../lib/realtime-session';
import { Button } from '../components/button/Button';
import { Toggle } from '../components/toggle/Toggle';
import { french_instructions, spanish_instructions, tagalog_instructions, english_instructions, mandarin_instructions } from '../utils/translation_prompts.js';
import { WavRecorder } from '../lib/wavtools/index.js';
import './Styles.scss';
import { io, Socket } from 'socket.io-client';

const REALTIME_RELAY_URL = process.env.REACT_APP_REALTIME_RELAY_URL || 'ws://127.0.0.1:8081';
// Define language codes and their corresponding instructions
const languageConfigs = [
  { code: 'fr', instructions: french_instructions },
  { code: 'es', instructions: spanish_instructions },
  { code: 'tl', instructions: tagalog_instructions },
  { code: 'en', instructions: english_instructions },
  { code: 'zh', instructions: mandarin_instructions },
];

// Map language codes to full names
const languageNames: Record<string, string> = {
  fr: 'French',
  es: 'Spanish',
  tl: 'Tagalog',
  en: 'English',
  zh: 'Mandarin',
};

// SpeakerPage component handles real-time audio recording and streaming for multiple languages
export function SpeakerPage() {
  const [isConnected, setIsConnected] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [canPushToTalk, setCanPushToTalk] = useState(true);
  const [transcripts, setTranscripts] = useState<{ transcript: string; language: string }[]>([]);
  const [showTranscripts, setShowTranscripts] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState(false);
  const [connectionError, setConnectionError] = useState(false);

  const wavRecorderRef = useRef<WavRecorder>(
    new WavRecorder({ sampleRate: 24000 })
  );

  const socketRef = useRef<Socket | null>(null);

  const sessions = useRef<RealtimeSession[]>([]);
  const closeSessions = useCallback(() => {
    for (const session of sessions.current) session.disconnect();
    sessions.current = [];
  }, []);

  const connectConversation = useCallback(async () => {
    const recorder = wavRecorderRef.current;
    setIsLoading(true);
    setConnectionError(false);
    try {
      await recorder.begin();
      await Promise.all(languageConfigs.map(({ code, instructions }) => {
        const session = new RealtimeSession(REALTIME_RELAY_URL);
        sessions.current.push(session);
        return session.connect(instructions, (event) => {
          if (event.type === "response.output_audio.delta" && event.delta) {
            const audio = Uint8Array.from(atob(event.delta), (byte) => byte.charCodeAt(0));
            socketRef.current?.emit("mirrorAudio:" + code, audio.buffer);
          }
          if (event.type === "response.output_audio_transcript.done" && event.transcript) {
            const transcript = event.transcript;
            setTranscripts((previous) => [{ transcript, language: code }, ...previous]);
          }
        });
      }));
      setCanPushToTalk(true);
      setIsConnected(true);
    } catch (error) {
      closeSessions();
      setConnectionError(true);
      if (recorder.getStatus() !== "ended") await recorder.end();
      console.error("Could not connect to the local Realtime relay", error);
    } finally {
      setIsLoading(false);
    }
  }, [closeSessions]);

  const disconnectConversation = useCallback(async () => {
    setIsConnected(false);
    setIsRecording(false);
    closeSessions();
    await wavRecorderRef.current.end();
  }, [closeSessions]);

  const startRecording = async () => {
    setIsRecording(true);
    const wavRecorder = wavRecorderRef.current;

    await wavRecorder.record((data) => {
      // Send mic PCM to all clients
      for (const session of sessions.current) session.appendInputAudio(data.mono);
    });
  };

  const stopRecording = async () => {
    setIsRecording(false);
    const wavRecorder = wavRecorderRef.current;

    if (wavRecorder.getStatus() === 'recording') {
      await wavRecorder.pause();
    }

    // Create response for all clients
    for (const session of sessions.current) session.createResponse();
  };

  const changeTurnEndType = async (value: string) => {
    const wavRecorder = wavRecorderRef.current;

    if (value === 'none') {
      // If 'none' is selected, pause the recorder and disable turn detection for all clients
      await wavRecorder.pause();
      for (const session of sessions.current) session.setVoiceActivityDetection(false);
      // Allow manual push-to-talk
      setCanPushToTalk(true);
    } else {
      // If 'server_vad' is selected, enable server-based voice activity detection for all clients
      for (const session of sessions.current) session.setVoiceActivityDetection(true);
      await wavRecorder.record((data) => {
        for (const session of sessions.current) session.appendInputAudio(data.mono);
      });
      setCanPushToTalk(false);
    }
  };

  const toggleTranscriptsVisibility = () => {
    setShowTranscripts((prev) => !prev);
  };

  useEffect(() => {
    // Connect to mirror server
    socketRef.current = io('http://localhost:3001'); 
    return () => {
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, []);

  useEffect(() => {
    const recorder = wavRecorderRef.current;
    return () => {
      closeSessions();
      if (recorder.getStatus() !== "ended") void recorder.end();
    };
  }, [closeSessions]);

  return (
    <div className="speaker-page">
      <h1>Speaker Page</h1>
      {connectionError && <p role="alert">Could not connect. Check that the local Realtime relay is running.</p>}
      <div className="card">
        <div className="card-content">
          <p>Connect to send audio in French, Spanish, English, Mandarin, and Tagalog</p>
          <div className="tooltip-container">
            <button className="tooltip-trigger">Instructions</button>
            <div className="tooltip-content">
              <p><strong>Manual Mode:</strong> Click 'Start Recording' to begin translating your speech. Click 'Stop Recording' to end the translation.</p>
              <p><strong>VAD Mode:</strong> Voice Activity Detection automatically starts and stops recording based on your speech. No need to manually control the recording.</p>
            </div>
          </div>
        </div>
        <div className="toggle-container">
          {isConnected && (
            <Toggle
              defaultValue={false}
              labels={['Manual', 'VAD']}
              values={['none', 'server_vad']}
              onChange={(_, value) => changeTurnEndType(value)}
            />
          )}
        </div>
        <div className="card-footer">
          {isConnected ? (
            <Button label="Disconnect" onClick={disconnectConversation} />
          ) : (
            <Button
              label={isLoading ? 'Connecting...' : 'Connect'}
              onClick={connectConversation}
              disabled={isLoading}
            />
          )}
          {isConnected && canPushToTalk && (
            <Button
              label={isRecording ? 'Stop Recording' : 'Start Recording'}
              onClick={isRecording ? stopRecording : startRecording}
              disabled={!isConnected}
            />
          )}
        </div>
      </div>
      <div className="transcript-list">
        <Button label={showTranscripts ? 'Hide Transcripts' : 'Show Transcripts'} onClick={toggleTranscriptsVisibility} />
        {showTranscripts && (
          <table>
            <tbody>
              {transcripts.map(({ transcript, language }, index) => (
                <tr key={index}>
                  <td>{languageNames[language]}</td>
                  <td>
                    <div className="transcript-box">{transcript}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}