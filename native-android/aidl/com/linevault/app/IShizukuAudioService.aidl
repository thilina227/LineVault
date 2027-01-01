package com.linevault.app;

import android.os.ParcelFileDescriptor;

interface IShizukuAudioService {
    void destroy() = 16777114;
    String startRecording(in ParcelFileDescriptor outputFd, int sampleRate) = 1;
    int stopRecording() = 2;
    boolean isRecording() = 3;
    int getPeakAmplitude() = 4;
    String getAudioSourceUsed() = 5;
}
