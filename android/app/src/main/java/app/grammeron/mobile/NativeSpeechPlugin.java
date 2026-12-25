package app.grammeron.mobile;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

@CapacitorPlugin(
    name = "NativeSpeech",
    permissions = {
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class NativeSpeechPlugin extends Plugin {

    private SpeechRecognizer speechRecognizer;
    private int activeSessionId = 0;
    private boolean sessionFinished = false;
    private boolean stopRequested = false;
    private String latestPartial = "";

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", SpeechRecognizer.isRecognitionAvailable(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void startListening(PluginCall call) {
        if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
            call.reject("Android Speech Recognition service is not available on this device.");
            return;
        }

        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "microphonePermsCallback");
            return;
        }

        beginRecognition(call);
    }

    @PermissionCallback
    private void microphonePermsCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            beginRecognition(call);
        } else {
            call.reject("Microphone permission is required for voice dictation.");
        }
    }

    private void beginRecognition(PluginCall call) {
        final String language = call.getString("language", "");
        final boolean preferOffline = Boolean.TRUE.equals(call.getBoolean("preferOffline", false));
        final Integer pauseSilenceMsObj = call.getInt("pauseSilenceMs");
        final long pauseSilenceMs = pauseSilenceMsObj != null && pauseSilenceMsObj > 0 ? pauseSilenceMsObj.longValue() : 0L;

        getActivity().runOnUiThread(() -> {
            destroyRecognizerLocked();

            activeSessionId += 1;
            final int mySessionId = activeSessionId;
            sessionFinished = false;
            stopRequested = false;
            latestPartial = "";

            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            speechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                    if (mySessionId != activeSessionId) return;
                    notifyListeners("speechReady", new JSObject());
                }

                @Override
                public void onBeginningOfSpeech() {}

                @Override
                public void onRmsChanged(float rmsdB) {}

                @Override
                public void onBufferReceived(byte[] buffer) {}

                @Override
                public void onEndOfSpeech() {}

                @Override
                public void onError(int error) {
                    if (mySessionId != activeSessionId || sessionFinished) return;
                    sessionFinished = true;

                    if (stopRequested && !latestPartial.trim().isEmpty()
                        && (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)) {
                        JSObject result = new JSObject();
                        result.put("text", latestPartial.trim());
                        result.put("isFinal", true);
                        destroyRecognizerLocked();
                        notifyListeners("speechResult", result);
                        return;
                    }

                    destroyRecognizerLocked();
                    JSObject err = new JSObject();
                    err.put("code", mapErrorCode(error));
                    err.put("message", mapErrorMessage(error, preferOffline));
                    notifyListeners("speechError", err);
                }

                @Override
                public void onResults(Bundle results) {
                    if (mySessionId != activeSessionId || sessionFinished) return;
                    sessionFinished = true;

                    ArrayList<String> matches = results != null
                        ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        : null;
                    String text = (matches != null && !matches.isEmpty() && matches.get(0) != null)
                        ? matches.get(0).trim()
                        : latestPartial.trim();

                    destroyRecognizerLocked();
                    JSObject result = new JSObject();
                    result.put("text", text);
                    result.put("isFinal", true);
                    notifyListeners("speechResult", result);
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    if (mySessionId != activeSessionId || sessionFinished) return;
                    ArrayList<String> matches = partialResults != null
                        ? partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        : null;
                    if (matches != null && !matches.isEmpty() && matches.get(0) != null) {
                        String text = matches.get(0).trim();
                        if (!text.isEmpty()) {
                            latestPartial = text;
                            JSObject partial = new JSObject();
                            partial.put("text", text);
                            notifyListeners("speechPartial", partial);
                        }
                    }
                }

                @Override
                public void onEvent(int eventType, Bundle params) {}
            });

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());

            if (language != null && !language.trim().isEmpty() && !"auto".equalsIgnoreCase(language.trim())) {
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language.trim());
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language.trim());
            }
            if (preferOffline) {
                intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            }
            if (pauseSilenceMs > 0) {
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, pauseSilenceMs);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, pauseSilenceMs);
            }

            try {
                speechRecognizer.startListening(intent);
                JSObject started = new JSObject();
                started.put("listening", true);
                call.resolve(started);
            } catch (Exception ex) {
                destroyRecognizerLocked();
                call.reject("Could not start Android Speech Recognition: " + ex.getMessage());
            }
        });
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            stopRequested = true;
            if (speechRecognizer != null && !sessionFinished) {
                try {
                    speechRecognizer.stopListening();
                } catch (Exception ignored) {
                    // Recognizer may have already stopped.
                }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void cancelListening(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            activeSessionId += 1;
            sessionFinished = true;
            latestPartial = "";
            destroyRecognizerLocked();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (getActivity() != null) {
            getActivity().runOnUiThread(this::destroyRecognizerLocked);
        }
        super.handleOnDestroy();
    }

    private void destroyRecognizerLocked() {
        if (speechRecognizer != null) {
            try {
                speechRecognizer.cancel();
            } catch (Exception ignored) {}
            try {
                speechRecognizer.destroy();
            } catch (Exception ignored) {}
            speechRecognizer = null;
        }
    }

    private String mapErrorCode(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_NO_MATCH:
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "no_speech";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "network";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "permission_denied";
            case SpeechRecognizer.ERROR_AUDIO:
                return "audio_error";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "busy";
            default:
                return "speech_error";
        }
    }

    private String mapErrorMessage(int error, boolean preferOffline) {
        switch (error) {
            case SpeechRecognizer.ERROR_NO_MATCH:
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "No clear speech was detected. Try speaking clearly into the microphone.";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return preferOffline
                    ? "Offline speech pack unavailable for this language."
                    : "Could not reach Google Speech Recognition service.";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "Microphone permission is required for voice dictation.";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "Speech recognition service is busy. Try again in a moment.";
            case SpeechRecognizer.ERROR_AUDIO:
                return "Microphone audio capture failed.";
            default:
                return "Android Speech Recognition failed (code " + error + ").";
        }
    }
}
