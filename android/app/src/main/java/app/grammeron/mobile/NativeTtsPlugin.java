package app.grammeron.mobile;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.audiofx.LoudnessEnhancer;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name = "NativeTts")
public class NativeTtsPlugin extends Plugin implements TextToSpeech.OnInitListener {

    private static final int DEFAULT_LOUDNESS_GAIN_MB = 1200; // +12 dB speech boost via AudioEffect limiter

    private TextToSpeech tts;
    private LoudnessEnhancer loudnessEnhancer;
    private AudioManager audioManager;
    private int audioSessionId = AudioManager.ERROR;
    private volatile boolean ttsReady = false;
    private volatile int initStatus = TextToSpeech.ERROR;
    private final CountDownLatch initLatch = new CountDownLatch(1);
    private final Map<String, PluginCall> pendingCalls = new ConcurrentHashMap<>();

    @Override
    public void load() {
        super.load();
        Context ctx = getContext();
        audioManager = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        if (audioManager != null) {
            try {
                audioSessionId = audioManager.generateAudioSessionId();
            } catch (Throwable ignored) {
                audioSessionId = AudioManager.ERROR;
            }
        }
        initTtsEngine(ctx);
    }

    private void initTtsEngine(Context ctx) {
        try {
            tts = new TextToSpeech(ctx, this);
            tts.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            );
            tts.setOnUtteranceProgressListener(
                new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {}

                    @Override
                    public void onDone(String utteranceId) {
                        PluginCall pending = pendingCalls.remove(utteranceId);
                        if (pending != null) {
                            pending.resolve();
                        }
                    }

                    @Override
                    public void onError(String utteranceId) {
                        PluginCall pending = pendingCalls.remove(utteranceId);
                        if (pending != null) {
                            pending.reject("Android Text-to-Speech synthesis failed.");
                        }
                    }

                    @Override
                    public void onRangeStart(String utteranceId, int start, int end, int frame) {
                        if (!pendingCalls.containsKey(utteranceId)) return;
                        JSObject data = new JSObject();
                        data.put("start", start);
                        data.put("end", end);
                        notifyListeners("speechRangeStart", data);
                    }
                }
            );
        } catch (Throwable ignored) {
            initLatch.countDown();
        }
    }

    @Override
    public void onInit(int status) {
        initStatus = status;
        ttsReady = status == TextToSpeech.SUCCESS;
        initLatch.countDown();
    }

    private boolean awaitTtsReady() {
        if (ttsReady) return true;
        try {
            initLatch.await(3, TimeUnit.SECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        return tts != null && initStatus == TextToSpeech.SUCCESS;
    }

    private void ensureLoudnessBoost(int targetGainMb) {
        if (audioSessionId == AudioManager.ERROR || audioSessionId <= 0) return;
        try {
            if (loudnessEnhancer == null) {
                loudnessEnhancer = new LoudnessEnhancer(audioSessionId);
            }
            loudnessEnhancer.setTargetGain(Math.max(0, Math.min(2000, targetGainMb)));
            loudnessEnhancer.setEnabled(true);
        } catch (Throwable ignored) {
            releaseLoudnessEnhancer();
        }
    }

    private void releaseLoudnessEnhancer() {
        if (loudnessEnhancer != null) {
            try {
                loudnessEnhancer.release();
            } catch (Throwable ignored) {}
            loudnessEnhancer = null;
        }
    }

    @PluginMethod
    public void isLanguageSupported(PluginCall call) {
        String lang = call.getString("lang", "en-US");
        if (!awaitTtsReady()) {
            JSObject result = new JSObject();
            result.put("supported", false);
            call.resolve(result);
            return;
        }
        Locale locale = Locale.forLanguageTag(lang);
        int availability = tts.isLanguageAvailable(locale);
        boolean supported =
            availability == TextToSpeech.LANG_AVAILABLE
                || availability == TextToSpeech.LANG_COUNTRY_AVAILABLE
                || availability == TextToSpeech.LANG_COUNTRY_VAR_AVAILABLE;
        JSObject result = new JSObject();
        result.put("supported", supported);
        call.resolve(result);
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.resolve();
            return;
        }
        if (!awaitTtsReady()) {
            call.reject("Android Text-to-Speech engine is unavailable.");
            return;
        }

        String lang = call.getString("lang", "en-US");
        Float rateObj = call.getFloat("rate", 1.0f);
        Float pitchObj = call.getFloat("pitch", 1.0f);
        Float volumeObj = call.getFloat("volume", 1.0f);
        Integer gainMbObj = call.getInt("gainMb", DEFAULT_LOUDNESS_GAIN_MB);

        float rate = rateObj != null ? Math.max(0.5f, Math.min(2.0f, rateObj)) : 1.0f;
        float pitch = pitchObj != null ? Math.max(0.5f, Math.min(2.0f, pitchObj)) : 1.0f;
        float volume = volumeObj != null ? Math.max(0.0f, Math.min(1.0f, volumeObj)) : 1.0f;
        int gainMb = gainMbObj != null ? gainMbObj : DEFAULT_LOUDNESS_GAIN_MB;

        // Clear any lingering communication audio mode from WebView/SpeechRecognizer capture.
        if (audioManager != null) {
            try {
                if (audioManager.getMode() != AudioManager.MODE_NORMAL) {
                    audioManager.setMode(AudioManager.MODE_NORMAL);
                }
            } catch (Throwable ignored) {}
        }

        ensureLoudnessBoost(gainMb);
        stopPendingUtterances();

        String utteranceId = UUID.randomUUID().toString();
        pendingCalls.put(utteranceId, call);

        Bundle params = new Bundle();
        params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, utteranceId);
        params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume);
        if (audioSessionId != AudioManager.ERROR && audioSessionId > 0) {
            params.putInt(TextToSpeech.Engine.KEY_PARAM_SESSION_ID, audioSessionId);
        }

        tts.setLanguage(Locale.forLanguageTag(lang));
        tts.setSpeechRate(rate);
        tts.setPitch(pitch);

        int queued = tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
        if (queued == TextToSpeech.ERROR) {
            pendingCalls.remove(utteranceId);
            call.reject("Could not start Android Text-to-Speech playback.");
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopPendingUtterances();
        call.resolve();
    }

    private void stopPendingUtterances() {
        for (Map.Entry<String, PluginCall> entry : pendingCalls.entrySet()) {
            PluginCall pending = pendingCalls.remove(entry.getKey());
            if (pending != null) {
                pending.resolve();
            }
        }
        if (tts != null) {
            try {
                tts.stop();
            } catch (Throwable ignored) {}
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopPendingUtterances();
        releaseLoudnessEnhancer();
        if (tts != null) {
            try {
                tts.shutdown();
            } catch (Throwable ignored) {}
            tts = null;
        }
        super.handleOnDestroy();
    }
}
