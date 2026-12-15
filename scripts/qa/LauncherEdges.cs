// Optional Windows-only diagnostic, called only from smoke.ps1's disposable
// session. Samples the private test picker's own DC, never a desktop DC. No
// image or raw colours leave this method. This is a frame heuristic, not a
// screenshot of DWM's final composition.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace NexusQA {
    public static class LauncherEdges {
        [StructLayout(LayoutKind.Sequential)]
        struct Rect { public int L, T, R, B; }
        [StructLayout(LayoutKind.Sequential)]
        struct Point { public int X, Y; }

        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder b, int n);
        [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out Rect rect);
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect rect);
        [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref Point origin);
        [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
        [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
        [DllImport("user32.dll")] static extern IntPtr GetWindowDC(IntPtr h);
        [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
        [DllImport("gdi32.dll")] static extern uint GetPixel(IntPtr dc, int x, int y);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, uint attr, out Rect bounds, int size);

        public static bool IsPicker(uint pid) {
            var hwnd = GetForegroundWindow();
            uint owner;
            if (hwnd == IntPtr.Zero || GetWindowThreadProcessId(hwnd, out owner) == 0 || owner != pid)
                return false;
            var title = new StringBuilder(64);
            return GetWindowText(hwnd, title, 64) > 0 && title.ToString() == "Nexus";
        }

        // A highlight on a single icon must not trigger the same result as a
        // continuous stripe. Palette paper tones such as #fdfdff are not white.
        public static int WhiteRun(uint[][] strip) {
            int run = 0, longest = 0;
            foreach (var depth in strip) {
                if (depth == null || depth.Length < 10) throw new ArgumentException("Insufficient samples.");
                int white = 0;
                foreach (var rgb in depth) {
                    if (rgb == 0xffffffff) throw new InvalidOperationException("Window pixels unavailable.");
                    if ((rgb & 255) >= 254 && ((rgb >> 8) & 255) >= 254 && ((rgb >> 16) & 255) >= 254)
                        white++;
                }
                run = white * 10 >= depth.Length * 9 ? run + 1 : 0;
                longest = Math.Max(longest, run);
            }
            return longest;
        }

        static int[] Measure(IntPtr dc, Rect r, int guard, int depth) {
            var result = new int[4]; // left, top, right, bottom
            if (r.R-r.L <= 2*guard || r.B-r.T <= 2*guard) throw new InvalidOperationException("Too small.");
            for (int side=0; side<4; side++) {
                var strip = new uint[depth][];
                for (int d=0; d<depth; d++) {
                    var line = strip[d] = new uint[12];
                    for (int j=0; j<line.Length; j++) {
                        int x = r.L + guard + j*(r.R-r.L-2*guard-1)/(line.Length-1);
                        int y = r.T + guard + j*(r.B-r.T-2*guard-1)/(line.Length-1);
                        if (side==0) x = r.L + d;
                        if (side==1) y = r.T + d;
                        if (side==2) x = r.R - 1 - d;
                        if (side==3) y = r.B - 1 - d;
                        line[j] = GetPixel(dc, x, y);
                    }
                }
                result[side] = WhiteRun(strip);
            }
            return result;
        }

        public static Dictionary<string,object> Probe(uint pid) {
            var context = SetThreadDpiAwarenessContext(new IntPtr(-4)); // per-monitor v2
            if (context == IntPtr.Zero) throw new InvalidOperationException("DPI context unavailable.");
            try {
                var h = GetForegroundWindow();
                if (!IsPicker(pid) || h == IntPtr.Zero || h != GetForegroundWindow())
                    throw new InvalidOperationException("Synthetic picker lost focus.");
                Rect window, frame, client;
                var origin = new Point();
                uint dpi = GetDpiForWindow(h);
                if (dpi < 48 || !GetClientRect(h, out client) || !GetWindowRect(h, out window) ||
                    !ClientToScreen(h, ref origin) || DwmGetWindowAttribute(h, 9, out frame, Marshal.SizeOf<Rect>()) != 0)
                    throw new InvalidOperationException("Cannot determine client and frame geometry.");

                var insets = new [] {origin.X-frame.L, origin.Y-frame.T,
                                     frame.R-origin.X-client.R, frame.B-origin.Y-client.B};
                frame.L -= window.L; frame.T -= window.T;
                frame.R -= window.L; frame.B -= window.T;
                client.L = origin.X-window.L; client.T = origin.Y-window.T;
                client.R += client.L; client.B += client.T;
                if (Math.Min(frame.L,client.L)<0 || Math.Min(frame.T,client.T)<0 ||
                    Math.Max(frame.R,client.R)>window.R-window.L || Math.Max(frame.B,client.B)>window.B-window.T)
                    throw new InvalidOperationException("Window geometry inconsistent.");
                var dc = GetWindowDC(h);
                if (dc == IntPtr.Zero) throw new InvalidOperationException("Picker DC not readable.");
                try {
                    // Some composited windows return solid black/white to GDI.
                    // Never claim a pass when the content plane is unavailable.
                    var interior = new HashSet<uint>();
                    for(int i=1;i<8;i++) for(int j=1;j<6;j++) {
                        var colour = GetPixel(dc, client.L + (client.R-client.L)*i/8,
                                             client.T + (client.B-client.T)*j/6);
                        if (colour != 0xffffffff) interior.Add(colour);
                    }
                    if (interior.Count < 3) throw new InvalidOperationException("Inconclusive: blank GDI content.");
                    int guard = (int)Math.Ceiling(24.0*dpi/96);
                    int depth = (int)Math.Ceiling(8.0*dpi/96);
                    var outer = Measure(dc, frame, guard, depth);
                    var inner = Measure(dc, client, guard, depth);
                    if (h != GetForegroundWindow() || !IsPicker(pid))
                        throw new InvalidOperationException("Focus changed during inspection.");
                    return new Dictionary<string, object> {
                        {"dpi", dpi}, {"edge_order", "left, top, right, bottom"},
                        {"client_px", new [] {client.R-client.L, client.B-client.T}},
                        {"frame_minus_client_px", insets}, {"sample_depth_px", depth},
                        {"frame_white_run_px", outer}, {"client_white_run_px", inner},
                        {"suspect_band", Array.Exists(outer, v => v >= 2) || Array.Exists(inner, v => v >= 2)}
                    };
                } finally { ReleaseDC(h, dc); }
            } finally { SetThreadDpiAwarenessContext(context); }
        }
    }
}
