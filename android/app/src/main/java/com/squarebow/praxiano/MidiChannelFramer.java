package com.squarebow.praxiano;

/** One MIDI 1.0 byte stream per source. Only channel messages reach the WebView. */
final class MidiChannelFramer {
    interface Sink {
        void emit(int status, int first, int second, long timestamp);
    }

    private final Sink sink;
    private int status;
    private int first = -1;

    MidiChannelFramer(Sink sink) { this.sink = sink; }

    void receive(byte[] bytes, int offset, int count, long timestamp) {
        for (int i = offset; i < offset + count; i++) {
            int b = bytes[i] & 0xff;
            // Real-time bytes may interrupt even a partially received note.
            if (b >= 0xf8) continue;
            if (b >= 0x80) {
                // SysEx and system common cancel running status. Ignore their
                // data until the next explicit channel status arrives.
                status = b < 0xf0 ? b : 0;
                first = -1;
            } else if (status != 0) {
                if (status >= 0xc0 && status < 0xe0) {
                    sink.emit(status, b, -1, timestamp);
                } else if (first < 0) {
                    first = b;
                } else {
                    sink.emit(status, first, b, timestamp);
                    first = -1;
                }
            }
        }
    }
}
