package app.grammeron.mobile;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSArray;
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
    private int disconnectRetryCount = 0;
    private String latestPartial = "";
    private String latestDetectedLanguage = "";
    private boolean languageSwitchExtrasApplied = false;
    private boolean langSwitchFallbackRetried = false;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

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
        final JSArray altArray = call.getArray("alternateLanguages");
        final ArrayList<String> alternateLanguages = new ArrayList<>();
        if (altArray != null) {
            for (int i = 0; i < altArray.length(); i += 1) {
                try {
                    String tag = altArray.getString(i);
                    if (tag != null && !tag.trim().isEmpty()) {
                        alternateLanguages.add(tag.trim());
                    }
                } catch (Exception ignored) {
                    // Ignore non-string alternate language entries.
                }
            }
        }
        final boolean preferOffline = Boolean.TRUE.equals(call.getBoolean("preferOffline", false));
        final Integer pauseSilenceMsObj = call.getInt("pauseSilenceMs");
        final long pauseSilenceMs = pauseSilenceMsObj != null && pauseSilenceMsObj > 0 ? pauseSilenceMsObj.longValue() : 0L;

        getActivity().runOnUiThread(() -> {
            destroyRecognizerLocked(true);

            activeSessionId += 1;
            final int mySessionId = activeSessionId;
            sessionFinished = false;
            stopRequested = false;
            disconnectRetryCount = 0;
            langSwitchFallbackRetried = false;
            latestPartial = "";
            latestDetectedLanguage = "";

            final Intent baseIntent = buildRecognitionIntent(
                language,
                alternateLanguages,
                preferOffline,
                pauseSilenceMs,
                false
            );
            final Intent intent = buildRecognitionIntent(
                language,
                alternateLanguages,
                preferOffline,
                pauseSilenceMs,
                true
            );

            try {
                startRecognizerSession(mySessionId, intent, baseIntent, preferOffline);
                JSObject started = new JSObject();
                started.put("listening", true);
                call.resolve(started);
            } catch (Exception ex) {
                destroyRecognizerLocked(false);
                call.reject("Could not start Android Speech Recognition: " + ex.getMessage());
            }
        });
    }

    private Intent buildRecognitionIntent(
        String language,
        ArrayList<String> alternateLanguages,
        boolean preferOffline,
        long pauseSilenceMs,
        boolean includeLanguageSwitchExtras
    ) {
        final Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());

        String trimmedPrimary = language != null ? language.trim() : "";
        boolean hasConcretePrimary = !trimmedPrimary.isEmpty() && !"auto".equalsIgnoreCase(trimmedPrimary);

        if (hasConcretePrimary) {
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, trimmedPrimary);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, trimmedPrimary);
        }
        if (preferOffline) {
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        }
        if (pauseSilenceMs > 0) {
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, pauseSilenceMs);
            intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, pauseSilenceMs);
        }

        if (includeLanguageSwitchExtras && Build.VERSION.SDK_INT >= 34) {
            ArrayList<String> allowed = new ArrayList<>();
            if (hasConcretePrimary) {
                allowed.add(trimmedPrimary);
            }
            for (String alt : alternateLanguages) {
                if (!"auto".equalsIgnoreCase(alt) && !allowed.contains(alt)) {
                    allowed.add(alt);
                }
            }

            if (allowed.size() >= 2) {
                intent.putExtra(RecognizerIntent.EXTRA_ENABLE_LANGUAGE_DETECTION, true);
                intent.putStringArrayListExtra(
                    RecognizerIntent.EXTRA_LANGUAGE_DETECTION_ALLOWED_LANGUAGES,
                    allowed
                );
                intent.putExtra(
                    RecognizerIntent.EXTRA_ENABLE_LANGUAGE_SWITCH,
                    RecognizerIntent.LANGUAGE_SWITCH_QUICK_RESPONSE
                );
                intent.putStringArrayListExtra(
                    RecognizerIntent.EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES,
                    allowed
                );
                languageSwitchExtrasApplied = true;
            } else if (!hasConcretePrimary) {
                intent.putExtra(RecognizerIntent.EXTRA_ENABLE_LANGUAGE_DETECTION, true);
                languageSwitchExtrasApplied = true;
            } else {
                languageSwitchExtrasApplied = false;
            }
        } else if (!includeLanguageSwitchExtras) {
            languageSwitchExtrasApplied = false;
        }

        return intent;
    }

    private void startRecognizerSession(
        final int mySessionId,
        final Intent intent,
        final Intent fallbackIntent,
        final boolean preferOffline
    ) {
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
            public void onLanguageDetection(Bundle results) {
                if (mySessionId != activeSessionId || sessionFinished || results == null) return;
                String detected = results.getString(SpeechRecognizer.DETECTED_LANGUAGE, "");
                if (detected != null && !detected.trim().isEmpty()) {
                    latestDetectedLanguage = detected.trim();
                }
            }

            @Override
            public void onError(int error) {
                if (mySessionId != activeSessionId || sessionFinished) return;

                boolean recoverablePartial = !latestPartial.trim().isEmpty()
                    && (error == SpeechRecognizer.ERROR_NO_MATCH
                        || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                        || error == SpeechRecognizer.ERROR_SERVER_DISCONNECTED);

                if (recoverablePartial) {
                    sessionFinished = true;
                    String text = latestPartial.trim();
                    destroyRecognizerLocked(false);
                    JSObject result = new JSObject();
                    result.put("text", text);
                    result.put("isFinal", true);
                    if (!latestDetectedLanguage.isEmpty()) {
                        result.put("detectedLanguage", latestDetectedLanguage);
                    }
                    notifyListeners("speechResult", result);
                    return;
                }

                // Fall back to base intent without language-switch extras if the OEM speech service rejects them.
                if (
                    languageSwitchExtrasApplied
                        && !langSwitchFallbackRetried
                        && !stopRequested
                        && (error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED
                            || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE
                            || error == SpeechRecognizer.ERROR_CLIENT)
                ) {
                    langSwitchFallbackRetried = true;
                    destroyRecognizerLocked(false);
                    mainHandler.postDelayed(() -> {
                        if (mySessionId != activeSessionId || sessionFinished || getActivity() == null) return;
                        try {
                            startRecognizerSession(mySessionId, fallbackIntent, fallbackIntent, preferOffline);
                        } catch (Exception ex) {
                            sessionFinished = true;
                            destroyRecognizerLocked(false);
                            JSObject err = new JSObject();
                            err.put("code", mapErrorCode(error));
                            err.put("message", mapErrorMessage(error, preferOffline));
                            notifyListeners("speechError", err);
                        }
                    }, 150L);
                    return;
                }

                // Retry once on transient RecognitionService cold disconnect before failing.
                if (error == SpeechRecognizer.ERROR_SERVER_DISCONNECTED && disconnectRetryCount < 1 && !stopRequested) {
                    disconnectRetryCount += 1;
                    destroyRecognizerLocked(false);
                    mainHandler.postDelayed(() -> {
                        if (mySessionId != activeSessionId || sessionFinished || getActivity() == null) return;
                        try {
                            startRecognizerSession(mySessionId, intent, fallbackIntent, preferOffline);
                        } catch (Exception ex) {
                            sessionFinished = true;
                            destroyRecognizerLocked(false);
                            JSObject err = new JSObject();
                            err.put("code", "server_disconnected");
                            err.put("message", mapErrorMessage(error, preferOffline));
                            notifyListeners("speechError", err);
                        }
                    }, 250L);
                    return;
                }

                sessionFinished = true;
                destroyRecognizerLocked(false);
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
                String detected = results != null
                    ? results.getString(SpeechRecognizer.DETECTED_LANGUAGE, "")
                    : "";
                String resolvedDetected = (detected != null && !detected.trim().isEmpty())
                    ? detected.trim()
                    : latestDetectedLanguage;

                destroyRecognizerLocked(false);
                JSObject result = new JSObject();
                result.put("text", text);
                result.put("isFinal", true);
                if (!resolvedDetected.isEmpty()) {
                    result.put("detectedLanguage", resolvedDetected);
                }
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
        speechRecognizer.startListening(intent);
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
            destroyRecognizerLocked(true);
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> destroyRecognizerLocked(true));
        }
        super.handleOnDestroy();
    }

    private void destroyRecognizerLocked(boolean cancelBeforeDestroy) {
        if (speechRecognizer != null) {
            if (cancelBeforeDestroy) {
                try {
                    speechRecognizer.cancel();
                } catch (Exception ignored) {}
            }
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
            case SpeechRecognizer.ERROR_SERVER_DISCONNECTED:
                return "server_disconnected";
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
            case SpeechRecognizer.ERROR_SERVER_DISCONNECTED:
                return "Speech recognition service temporarily disconnected.";
            default:
                return "Android Speech Recognition failed (code " + error + ").";
        }
    }
}
