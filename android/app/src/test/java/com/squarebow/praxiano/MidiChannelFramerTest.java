package com.squarebow.praxiano;

import java.util.ArrayList;
import java.util.List;
import org.junit.Test;
import static org.junit.Assert.assertEquals;

public class MidiChannelFramerTest {
    private final List<String> events = new ArrayList<>();
    private final MidiChannelFramer framer = new MidiChannelFramer((status, a, b, time) ->
        events.add(status + ":" + a + ":" + b + ":" + time));

    @Test public void realtimeDoesNotInterruptNotesOrRunningStatus() {
        framer.receive(new byte[] {0, (byte)0x91, 60, (byte)0xf8}, 1, 3, 10);
        framer.receive(new byte[] {(byte)0xfe, 90, 60, 0, (byte)0xff}, 0, 5, 20);
        assertEquals(List.of("145:60:90:20", "145:60:0:20"), events);
    }

    @Test public void systemMessagesCancelPartialAndRunningStatus() {
        byte[] bytes = {(byte)0x90, 61, (byte)0xf0, 1, 2, (byte)0xf7, 60, 80,
            (byte)0xb0, 64, 127, (byte)0xf2, 3, 4, 64, 0, (byte)0x80, 61, 0};
        framer.receive(bytes, 0, bytes.length, 30);
        assertEquals(List.of("176:64:127:30", "128:61:0:30"), events);
    }

    @Test public void shortChannelMessagesPreserveLength() {
        byte[] bytes = {(byte)0xc0, 1, 2, (byte)0xdf, 3, (byte)0xe0, 0, 64};
        framer.receive(bytes, 0, bytes.length, 40);
        assertEquals(List.of("192:1:-1:40", "192:2:-1:40", "223:3:-1:40", "224:0:64:40"), events);
    }
}
