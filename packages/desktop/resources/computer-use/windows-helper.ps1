$ErrorActionPreference = "Stop"

Add-Type -AssemblyName UIAutomationClient | Out-Null
Add-Type -AssemblyName UIAutomationTypes | Out-Null
Add-Type -AssemblyName WindowsBase | Out-Null
Add-Type -AssemblyName System.Windows.Forms | Out-Null
Add-Type -AssemblyName System.Drawing | Out-Null
Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null

$drawingReferences = @(
    [System.Drawing.Bitmap].Assembly.Location,
    [System.Windows.Forms.Form].Assembly.Location,
    [System.Windows.Automation.AutomationElement].Assembly.Location,
    [System.Windows.Automation.ControlType].Assembly.Location,
    [System.Windows.Rect].Assembly.Location
)

Add-Type -ReferencedAssemblies $drawingReferences -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

public static class SutradharWin32
{
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);
    [DllImport("shcore.dll")] public static extern int SetProcessDpiAwareness(int awareness);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc callback, IntPtr extraData);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);
    [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int dwProcessId);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int maxLength);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder text, int maxLength);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hWnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hWnd, int dwAttribute, out int pvAttribute, int cbAttribute);
    [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr hWnd, int x, int y, int width, int height, bool repaint);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int command);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT point);
    [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extraInfo);
    [DllImport("user32.dll")] public static extern uint SendInput(uint count, INPUT[] inputs, int size);

    public const int SM_XVIRTUALSCREEN = 76;
    public const int SM_YVIRTUALSCREEN = 77;
    public const int SM_CXVIRTUALSCREEN = 78;
    public const int SM_CYVIRTUALSCREEN = 79;

    public const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
    public const int DWMWA_CLOAKED = 14;
    public const int SW_MAXIMIZE = 3;
    public const int SW_MINIMIZE = 6;
    public const int SW_RESTORE = 9;
    public const uint SWP_NOSIZE = 0x0001;
    public const uint SWP_NOMOVE = 0x0002;
    public const uint SWP_NOZORDER = 0x0004;
    public const uint SWP_NOACTIVATE = 0x0010;
    public const uint SWP_SHOWWINDOW = 0x0040;
    public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);

    public static void EnablePerMonitorDpiAwareness()
    {
        try
        {
            // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
            if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return;
        }
        catch { }
        try
        {
            // PROCESS_PER_MONITOR_DPI_AWARE = 2
            if (SetProcessDpiAwareness(2) == 0) return;
        }
        catch { }
        try { SetProcessDPIAware(); } catch { }
    }

    public static bool IsWindowCloaked(IntPtr hWnd)
    {
        try
        {
            int cloaked = 0;
            if (DwmGetWindowAttribute(hWnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0)
            {
                return cloaked != 0;
            }
        }
        catch { }
        return false;
    }

    public static bool ForceForegroundWindow(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero) return false;
        if (IsIconic(hWnd))
        {
            ShowWindow(hWnd, SW_RESTORE);
            Thread.Sleep(45);
        }
        if (GetForegroundWindow() == hWnd) return true;

        try { AllowSetForegroundWindow(-1); } catch { }

        IntPtr fg = GetForegroundWindow();
        uint fgPid;
        uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out fgPid) : 0;
        uint targetPid;
        uint targetThread = GetWindowThreadProcessId(hWnd, out targetPid);
        uint currentThread = GetCurrentThreadId();

        bool attachedFg = false;
        bool attachedTarget = false;
        try
        {
            if (fgThread != 0 && fgThread != currentThread)
            {
                attachedFg = AttachThreadInput(currentThread, fgThread, true);
            }
            if (targetThread != 0 && targetThread != currentThread)
            {
                attachedTarget = AttachThreadInput(currentThread, targetThread, true);
            }
            BringWindowToTop(hWnd);
            SetForegroundWindow(hWnd);
            if (GetForegroundWindow() != hWnd)
            {
                SwitchToThisWindow(hWnd, true);
            }
        }
        finally
        {
            if (attachedTarget) AttachThreadInput(currentThread, targetThread, false);
            if (attachedFg) AttachThreadInput(currentThread, fgThread, false);
        }

        if (GetForegroundWindow() != hWnd)
        {
            // Alt-key unlock fallback for strict foreground lock
            SendVirtualKey(0x12, false);
            SendVirtualKey(0x12, true);
            SetForegroundWindow(hWnd);
            BringWindowToTop(hWnd);
        }
        return GetForegroundWindow() == hWnd;
    }

    public class WindowInfoDto
    {
        public string id;
        public string title;
        public string className;
        public int processId;
        public string processName;
        public int x;
        public int y;
        public int width;
        public int height;
        public bool focused;
        public bool minimized;
        public bool maximized;
    }

    public static List<WindowInfoDto> ListVisibleWindows()
    {
        var list = new List<WindowInfoDto>();
        IntPtr fg = GetForegroundWindow();
        EnumWindows((handle, lParam) =>
        {
            if (!IsWindowVisible(handle)) return true;
            if (IsWindowCloaked(handle)) return true;
            string title = WindowText(handle);
            if (string.IsNullOrWhiteSpace(title)) return true;
            RECT r;
            if (!GetWindowRect(handle, out r)) return true;
            int w = r.Right - r.Left;
            int h = r.Bottom - r.Top;
            if (w < 24 || h < 24) return true;
            uint pid;
            GetWindowThreadProcessId(handle, out pid);
            string proc = "";
            try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
            list.Add(new WindowInfoDto
            {
                id = handle.ToInt64().ToString(),
                title = title,
                className = WindowClass(handle),
                processId = (int)pid,
                processName = proc,
                x = r.Left,
                y = r.Top,
                width = w,
                height = h,
                focused = handle == fg,
                minimized = IsIconic(handle),
                maximized = IsZoomed(handle),
            });
            return true;
        }, IntPtr.Zero);
        return list;
    }

    public static IntPtr FindBestWindow(string query)
    {
        if (string.IsNullOrWhiteSpace(query) || query == "focused-window")
        {
            IntPtr fgNow = GetForegroundWindow();
            if (fgNow != IntPtr.Zero && IsWindowVisible(fgNow)) return fgNow;
            var all = ListVisibleWindows();
            foreach (var w in all)
            {
                if (!w.minimized && w.width > 120 && w.height > 80)
                {
                    long parsedFallback;
                    if (long.TryParse(w.id, out parsedFallback) && parsedFallback != 0) return new IntPtr(parsedFallback);
                }
            }
            return fgNow;
        }
        long parsed;
        if (long.TryParse(query.Trim(), out parsed) && parsed != 0)
        {
            return new IntPtr(parsed);
        }

        string needle = query.Trim().ToLowerInvariant();
        IntPtr bestHwnd = IntPtr.Zero;
        int bestScore = -1;
        IntPtr fg = GetForegroundWindow();

        EnumWindows((handle, lParam) =>
        {
            if (!IsWindowVisible(handle) || IsWindowCloaked(handle)) return true;
            string title = WindowText(handle);
            uint pid;
            GetWindowThreadProcessId(handle, out pid);
            string proc = "";
            try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
            string titleLow = (title ?? "").ToLowerInvariant();
            string procLow = (proc ?? "").ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(titleLow) && string.IsNullOrWhiteSpace(procLow)) return true;

            int score = 0;
            if (titleLow == needle) score = 120;
            else if (procLow == needle) score = 110;
            else if (titleLow.StartsWith(needle)) score = 95;
            else if (procLow.StartsWith(needle)) score = 90;
            else if (titleLow.Contains(needle)) score = 78;
            else if (procLow.Contains(needle)) score = 72;

            if (score <= 0) return true;
            if (!IsIconic(handle)) score += 10;
            if (handle == fg) score += 8;

            RECT r;
            if (GetWindowRect(handle, out r) && (r.Right - r.Left) > 80 && (r.Bottom - r.Top) > 50)
            {
                score += 6;
            }

            if (score > bestScore)
            {
                bestScore = score;
                bestHwnd = handle;
            }
            return true;
        }, IntPtr.Zero);

        return bestHwnd;
    }

    public static bool PromoteTopMost(long hwndValue)
    {
        if (hwndValue == 0) return false;
        IntPtr hWnd = new IntPtr(hwndValue);
        if (!IsWindowVisible(hWnd)) return false;
        return SetWindowPos(hWnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
    }
    public const uint WM_CLOSE = 0x0010;
    public const uint INPUT_MOUSE = 0;
    public const uint INPUT_KEYBOARD = 1;
    public const uint MOUSEEVENTF_MOVE = 0x0001;
    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    public const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    public const uint MOUSEEVENTF_WHEEL = 0x0800;
    public const uint MOUSEEVENTF_HWHEEL = 0x1000;
    public const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
    public const uint MOUSEEVENTF_ABSOLUTE = 0x8000;
    public const uint KEYEVENTF_KEYUP = 0x0002;
    public const uint KEYEVENTF_UNICODE = 0x0004;

    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int Dx; public int Dy; public uint MouseData; public uint Flags; public uint Time; public UIntPtr ExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort Vk; public ushort Scan; public uint Flags; public uint Time; public UIntPtr ExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT Mouse; [FieldOffset(0)] public KEYBDINPUT Keyboard; }
    [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint Type; public INPUTUNION Union; }

    public static void SendAbsoluteMouseMove(int x, int y)
    {
        int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
        int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        int vw = Math.Max(1, GetSystemMetrics(SM_CXVIRTUALSCREEN));
        int vh = Math.Max(1, GetSystemMetrics(SM_CYVIRTUALSCREEN));
        int absX = (int)Math.Round(((double)(x - vx) * 65535.0) / Math.Max(1, vw - 1));
        int absY = (int)Math.Round(((double)(y - vy) * 65535.0) / Math.Max(1, vh - 1));
        absX = Math.Max(0, Math.Min(65535, absX));
        absY = Math.Max(0, Math.Min(65535, absY));
        var move = new INPUT
        {
            Type = INPUT_MOUSE,
            Union = new INPUTUNION
            {
                Mouse = new MOUSEINPUT
                {
                    Dx = absX,
                    Dy = absY,
                    Flags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK
                }
            }
        };
        SendInput(1, new[] { move }, Marshal.SizeOf(typeof(INPUT)));
        SetCursorPos(x, y);
    }

    public static void SendMouseClick(int x, int y, string button, int clickCount, string speed)
    {
        SmoothMoveCursorWithSpeed(x, y, 10, speed);
        SendAbsoluteMouseMove(x, y);
        // Verify cursor reached exact physical pixel before clicking
        POINT cur;
        if (GetCursorPos(out cur) && (Math.Abs(cur.X - x) > 2 || Math.Abs(cur.Y - y) > 2))
        {
            SetCursorPos(x, y);
            SendAbsoluteMouseMove(x, y);
            Thread.Sleep(12);
        }
        Thread.Sleep(18);
        uint down = button == "right" ? MOUSEEVENTF_RIGHTDOWN : (button == "middle" ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_LEFTDOWN);
        uint up = button == "right" ? MOUSEEVENTF_RIGHTUP : (button == "middle" ? MOUSEEVENTF_MIDDLEUP : MOUSEEVENTF_LEFTUP);
        int count = Math.Max(1, Math.Min(3, clickCount));
        int structSize = Marshal.SizeOf(typeof(INPUT));
        for (int i = 0; i < count; i++)
        {
            var inputs = new INPUT[2];
            inputs[0] = new INPUT { Type = INPUT_MOUSE, Union = new INPUTUNION { Mouse = new MOUSEINPUT { Flags = down } } };
            inputs[1] = new INPUT { Type = INPUT_MOUSE, Union = new INPUTUNION { Mouse = new MOUSEINPUT { Flags = up } } };
            SendInput(1, new[] { inputs[0] }, structSize);
            Thread.Sleep(24);
            SendInput(1, new[] { inputs[1] }, structSize);
            if (i < count - 1) Thread.Sleep(42);
        }
    }

    public static void DrawLinearStroke(int[] xs, int[] ys, string button, int stepPx, int stepDelayMs)
    {
        if (xs == null || ys == null || xs.Length < 2 || ys.Length != xs.Length) return;
        int safeStepPx = Math.Max(2, Math.Min(24, stepPx <= 0 ? 4 : stepPx));
        int safeDelay = Math.Max(1, Math.Min(25, stepDelayMs <= 0 ? 4 : stepDelayMs));
        uint down = button == "right" ? MOUSEEVENTF_RIGHTDOWN : (button == "middle" ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_LEFTDOWN);
        uint up = button == "right" ? MOUSEEVENTF_RIGHTUP : (button == "middle" ? MOUSEEVENTF_MIDDLEUP : MOUSEEVENTF_LEFTUP);
        int structSize = Marshal.SizeOf(typeof(INPUT));

        // Position accurately at stroke start before pressing button down
        SendAbsoluteMouseMove(xs[0], ys[0]);
        Thread.Sleep(18);
        var downInput = new INPUT { Type = INPUT_MOUSE, Union = new INPUTUNION { Mouse = new MOUSEINPUT { Flags = down } } };
        SendInput(1, new[] { downInput }, structSize);
        Thread.Sleep(24);

        try
        {
            for (int seg = 1; seg < xs.Length; seg++)
            {
                int x0 = xs[seg - 1];
                int y0 = ys[seg - 1];
                int x1 = xs[seg];
                int y1 = ys[seg];
                double dx = x1 - x0;
                double dy = y1 - y0;
                double dist = Math.Sqrt(dx * dx + dy * dy);
                int steps = Math.Max(1, (int)Math.Ceiling(dist / safeStepPx));
                for (int s = 1; s <= steps; s++)
                {
                    double t = (double)s / steps;
                    int nx = (int)Math.Round(x0 + dx * t);
                    int ny = (int)Math.Round(y0 + dy * t);
                    SendAbsoluteMouseMove(nx, ny);
                    if (safeDelay > 0) Thread.Sleep(safeDelay);
                }
            }
            Thread.Sleep(18);
        }
        finally
        {
            var upInput = new INPUT { Type = INPUT_MOUSE, Union = new INPUTUNION { Mouse = new MOUSEINPUT { Flags = up } } };
            SendInput(1, new[] { upInput }, structSize);
            Thread.Sleep(18);
        }
    }

    public static void SendMouseWheel(int deltaX, int deltaY)
    {
        int structSize = Marshal.SizeOf(typeof(INPUT));
        if (deltaY != 0)
        {
            var input = new INPUT { Type = INPUT_MOUSE, Union = new INPUTUNION { Mouse = new MOUSEINPUT { Flags = MOUSEEVENTF_WHEEL, MouseData = unchecked((uint)deltaY) } } };
            SendInput(1, new[] { input }, structSize);
        }
        if (deltaX != 0)
        {
            var input = new INPUT { Type = INPUT_MOUSE, Union = new INPUTUNION { Mouse = new MOUSEINPUT { Flags = MOUSEEVENTF_HWHEEL, MouseData = unchecked((uint)deltaX) } } };
            SendInput(1, new[] { input }, structSize);
        }
    }

    public class UiaNodeDto
    {
        public int[] path;
        public string name;
        public string role;
        public string value;
        public string automationId;
        public string helpText;
        public string acceleratorKey;
        public bool enabled;
        public bool offscreen;
        public bool hasFocus;
        public string toggleState;
        public bool selected;
        public int x;
        public int y;
        public int width;
        public int height;
        public int clickX;
        public int clickY;
        public string[] actions;
    }

    private static bool IsInteractiveControlType(ControlType ct)
    {
        return ct == ControlType.Button ||
               ct == ControlType.Edit ||
               ct == ControlType.ComboBox ||
               ct == ControlType.CheckBox ||
               ct == ControlType.RadioButton ||
               ct == ControlType.MenuItem ||
               ct == ControlType.TabItem ||
               ct == ControlType.Hyperlink ||
               ct == ControlType.ListItem ||
               ct == ControlType.TreeItem ||
               ct == ControlType.SplitButton ||
               ct == ControlType.Slider ||
               ct == ControlType.DataItem ||
               ct == ControlType.Document ||
               ct == ControlType.Spinner;
    }

    public static List<UiaNodeDto> WalkUiaTree(IntPtr hWnd, int maxNodes, int maxDepth, int budgetMs)
    {
        var results = new List<UiaNodeDto>();
        var root = AutomationElement.FromHandle(hWnd);
        if (root == null) return results;

        RECT winRect;
        bool hasWinRect = GetWindowRect(hWnd, out winRect);
        var sw = Stopwatch.StartNew();
        var walker = TreeWalker.ControlViewWalker;

        WalkUiaRecursive(root, walker, new int[0], 0, maxNodes, maxDepth, budgetMs, sw, hasWinRect, winRect, results);
        return results;
    }

    private static void WalkUiaRecursive(
        AutomationElement el,
        TreeWalker walker,
        int[] path,
        int depth,
        int maxNodes,
        int maxDepth,
        int budgetMs,
        Stopwatch sw,
        bool hasWinRect,
        RECT winRect,
        List<UiaNodeDto> results)
    {
        if (results.Count >= maxNodes || depth > maxDepth || sw.ElapsedMilliseconds >= budgetMs) return;

        try
        {
            var cur = el.Current;
            var ct = cur.ControlType;
            bool offscreen = cur.IsOffscreen;
            var rect = cur.BoundingRectangle;
            bool validRect = !double.IsInfinity(rect.X) && !double.IsInfinity(rect.Y) &&
                             !double.IsInfinity(rect.Width) && !double.IsInfinity(rect.Height) &&
                             rect.Width >= 2 && rect.Height >= 2;

            // Prune deep completely offscreen non-root subtrees
            if (depth > 2 && offscreen && !validRect) return;

            string name = cur.Name ?? "";
            string autoId = cur.AutomationId ?? "";
            string helpText = cur.HelpText ?? "";
            string accel = cur.AcceleratorKey ?? "";
            string value = "";
            string toggleState = "";
            bool selected = false;
            var actions = new List<string>();

            object pat;
            if (el.TryGetCurrentPattern(InvokePattern.Pattern, out pat)) actions.Add("InvokePattern");
            if (el.TryGetCurrentPattern(ValuePattern.Pattern, out pat))
            {
                actions.Add("ValuePattern");
                try { value = ((ValuePattern)pat).Current.Value ?? ""; } catch { }
            }
            if (el.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pat))
            {
                actions.Add("SelectionItemPattern");
                try { selected = ((SelectionItemPattern)pat).Current.IsSelected; } catch { }
            }
            if (el.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out pat)) actions.Add("ExpandCollapsePattern");
            if (el.TryGetCurrentPattern(TogglePattern.Pattern, out pat))
            {
                actions.Add("TogglePattern");
                try { toggleState = ((TogglePattern)pat).Current.ToggleState.ToString(); } catch { }
            }
            if (el.TryGetCurrentPattern(ScrollItemPattern.Pattern, out pat)) actions.Add("ScrollItemPattern");
            if (el.TryGetCurrentPattern(RangeValuePattern.Pattern, out pat)) actions.Add("RangeValuePattern");

            bool interactive = IsInteractiveControlType(ct) || actions.Count > 0;
            bool isTextWithContent = ct == ControlType.Text && !string.IsNullOrWhiteSpace(name) && validRect && !offscreen;
            bool isContainerOnly = ct == ControlType.Pane || ct == ControlType.Group || ct == ControlType.Window || ct == ControlType.Custom || ct == ControlType.ScrollBar || ct == ControlType.TitleBar;

            bool shouldInclude = depth > 0 && validRect && !offscreen && (
                interactive ||
                isTextWithContent ||
                (!isContainerOnly && (!string.IsNullOrWhiteSpace(name) || !string.IsNullOrWhiteSpace(value)))
            );

            if (shouldInclude)
            {
                int bx = (int)Math.Round(rect.X);
                int by = (int)Math.Round(rect.Y);
                int bw = (int)Math.Round(rect.Width);
                int bh = (int)Math.Round(rect.Height);

                int cx = bx + bw / 2;
                int cy = by + bh / 2;

                // Clip center inside visible window rect if partially extending past edge
                if (hasWinRect)
                {
                    int visL = Math.Max(bx, winRect.Left + 2);
                    int visT = Math.Max(by, winRect.Top + 2);
                    int visR = Math.Min(bx + bw, winRect.Right - 2);
                    int visB = Math.Min(by + bh, winRect.Bottom - 2);
                    if (visR > visL && visB > visT)
                    {
                        cx = (visL + visR) / 2;
                        cy = (visT + visB) / 2;
                    }
                }

                // Prefer UIA's own clickable point when it lies inside the element rect
                try
                {
                    System.Windows.Point pt;
                    if (el.TryGetClickablePoint(out pt) &&
                        !double.IsNaN(pt.X) && !double.IsNaN(pt.Y) &&
                        pt.X >= bx && pt.X <= bx + bw && pt.Y >= by && pt.Y <= by + bh)
                    {
                        cx = (int)Math.Round(pt.X);
                        cy = (int)Math.Round(pt.Y);
                    }
                }
                catch { }

                results.Add(new UiaNodeDto
                {
                    path = path,
                    name = name.Length > 140 ? name.Substring(0, 140) : name,
                    role = ct != null ? ct.ProgrammaticName : "ControlType.Custom",
                    value = value.Length > 100 ? value.Substring(0, 100) : value,
                    automationId = autoId.Length > 80 ? autoId.Substring(0, 80) : autoId,
                    helpText = helpText.Length > 100 ? helpText.Substring(0, 100) : helpText,
                    acceleratorKey = accel,
                    enabled = cur.IsEnabled,
                    offscreen = offscreen,
                    hasFocus = cur.HasKeyboardFocus,
                    toggleState = toggleState,
                    selected = selected,
                    x = bx,
                    y = by,
                    width = bw,
                    height = bh,
                    clickX = cx,
                    clickY = cy,
                    actions = actions.ToArray()
                });
            }

            // Walk children via ControlViewWalker
            var child = walker.GetFirstChild(el);
            int childIdx = 0;
            while (child != null && results.Count < maxNodes && sw.ElapsedMilliseconds < budgetMs)
            {
                var nextPath = new int[path.Length + 1];
                Array.Copy(path, nextPath, path.Length);
                nextPath[path.Length] = childIdx;
                WalkUiaRecursive(child, walker, nextPath, depth + 1, maxNodes, maxDepth, budgetMs, sw, hasWinRect, winRect, results);
                child = walker.GetNextSibling(child);
                childIdx++;
            }
        }
        catch { }
    }

    public static AutomationElement ResolveUiaPath(IntPtr hWnd, int[] path)
    {
        var el = AutomationElement.FromHandle(hWnd);
        if (el == null) return null;
        if (path == null || path.Length == 0) return el;
        var walker = TreeWalker.ControlViewWalker;
        for (int i = 0; i < path.Length; i++)
        {
            int targetIdx = path[i];
            var child = walker.GetFirstChild(el);
            int idx = 0;
            while (child != null && idx < targetIdx)
            {
                child = walker.GetNextSibling(child);
                idx++;
            }
            if (child == null) return null;
            el = child;
        }
        return el;
    }

    public static UiaNodeDto GetFocusedControlInfo()
    {
        try
        {
            var el = AutomationElement.FocusedElement;
            if (el == null) return null;
            var cur = el.Current;
            var r = cur.BoundingRectangle;
            bool validRect = !double.IsInfinity(r.X) && !double.IsInfinity(r.Y) && !double.IsInfinity(r.Width) && !double.IsInfinity(r.Height);
            string val = "";
            object pat;
            if (el.TryGetCurrentPattern(ValuePattern.Pattern, out pat))
            {
                try { val = ((ValuePattern)pat).Current.Value ?? ""; } catch { }
            }
            return new UiaNodeDto
            {
                name = cur.Name ?? "",
                role = cur.ControlType != null ? cur.ControlType.ProgrammaticName : "",
                value = val.Length > 100 ? val.Substring(0, 100) : val,
                automationId = cur.AutomationId ?? "",
                enabled = cur.IsEnabled,
                hasFocus = true,
                x = validRect ? (int)Math.Round(r.X) : 0,
                y = validRect ? (int)Math.Round(r.Y) : 0,
                width = validRect ? (int)Math.Round(r.Width) : 0,
                height = validRect ? (int)Math.Round(r.Height) : 0,
                clickX = validRect ? (int)Math.Round(r.X + r.Width / 2) : 0,
                clickY = validRect ? (int)Math.Round(r.Y + r.Height / 2) : 0,
                actions = new string[0]
            };
        }
        catch { return null; }
    }

    public static string WindowText(IntPtr hWnd)
    {
        var builder = new StringBuilder(1024);
        GetWindowText(hWnd, builder, builder.Capacity);
        return builder.ToString();
    }

    public static string WindowClass(IntPtr hWnd)
    {
        var builder = new StringBuilder(512);
        GetClassName(hWnd, builder, builder.Capacity);
        return builder.ToString();
    }

    public static void MoveWindowFlush(IntPtr hWnd, int x, int y, int width, int height)
    {
        ShowWindow(hWnd, SW_RESTORE);
        RECT winRect, frameRect;
        int padLeft = 0, padTop = 0, padRight = 0, padBottom = 0;
        if (GetWindowRect(hWnd, out winRect) &&
            DwmGetWindowAttribute(hWnd, DWMWA_EXTENDED_FRAME_BOUNDS, out frameRect, Marshal.SizeOf(typeof(RECT))) == 0)
        {
            padLeft = Math.Max(0, frameRect.Left - winRect.Left);
            padTop = Math.Max(0, frameRect.Top - winRect.Top);
            padRight = Math.Max(0, winRect.Right - frameRect.Right);
            padBottom = Math.Max(0, winRect.Bottom - frameRect.Bottom);
        }
        MoveWindow(hWnd, x - padLeft, y - padTop, width + padLeft + padRight, height + padTop + padBottom, true);
    }

    public static void SmoothMoveCursor(int targetX, int targetY, int steps)
    {
        SmoothMoveCursorWithSpeed(targetX, targetY, steps, "human");
    }

    public static void SmoothMoveCursorWithSpeed(int targetX, int targetY, int steps, string speed)
    {
        POINT start;
        if (!GetCursorPos(out start))
        {
            SetCursorPos(targetX, targetY);
            return;
        }
        double dx = targetX - start.X;
        double dy = targetY - start.Y;
        double dist = Math.Sqrt(dx * dx + dy * dy);
        if (dist <= 10.0 || steps <= 1)
        {
            SetCursorPos(targetX, targetY);
            return;
        }

        string mode = string.IsNullOrEmpty(speed) ? "human" : speed.ToLowerInvariant();
        int sleepMs = mode == "fast" ? 2 : (mode == "precise" ? 4 : 3);
        int adaptiveSteps;
        if (dist <= 64.0)
        {
            adaptiveSteps = mode == "fast" ? 3 : 4;
        }
        else if (mode == "fast")
        {
            adaptiveSteps = Math.Max(4, Math.Min(8, (int)Math.Round(dist / 160.0) + 3));
        }
        else if (mode == "precise")
        {
            adaptiveSteps = Math.Max(8, Math.Min(18, (int)Math.Round(dist / 95.0) + 6));
        }
        else
        {
            adaptiveSteps = Math.Max(5, Math.Min(13, (int)Math.Round(dist / 120.0) + 4));
        }

        // Subtle perpendicular human forearm Bezier arc + minimum-jerk velocity profile (10t^3 - 15t^4 + 6t^5)
        double arcMag = dist > 70.0 ? Math.Min(26.0, dist * 0.055) : 0.0;
        double sign = ((start.X + targetY) % 2 == 0) ? 1.0 : -1.0;
        double perpX = dist > 1.0 ? (-dy / dist) * arcMag * sign : 0.0;
        double perpY = dist > 1.0 ? (dx / dist) * arcMag * sign : 0.0;
        double ctrlX = (start.X + targetX) * 0.5 + perpX;
        double ctrlY = (start.Y + targetY) * 0.5 + perpY;

        for (int i = 1; i < adaptiveSteps; i++)
        {
            double t = (double)i / adaptiveSteps;
            double s = t * t * t * (10.0 + t * (-15.0 + 6.0 * t));
            double inv = 1.0 - s;
            int nx = (int)Math.Round(inv * inv * start.X + 2.0 * inv * s * ctrlX + s * s * targetX);
            int ny = (int)Math.Round(inv * inv * start.Y + 2.0 * inv * s * ctrlY + s * s * targetY);
            SetCursorPos(nx, ny);
            Thread.Sleep(sleepMs);
        }
        SetCursorPos(targetX, targetY);
    }

    public static Bitmap CaptureBitmap(int x, int y, int width, int height)
    {
        var bitmap = new Bitmap(Math.Max(1, width), Math.Max(1, height), PixelFormat.Format32bppArgb);
        using (var graphics = Graphics.FromImage(bitmap))
        {
            graphics.CopyFromScreen(x, y, 0, 0, new Size(bitmap.Width, bitmap.Height), CopyPixelOperation.SourceCopy);
        }
        return bitmap;
    }

    public static void DrawCalibrationGridAndCursor(Bitmap bitmap, int originX, int originY, bool drawGrid, bool drawCursor, out int cursorX, out int cursorY)
    {
        POINT cur;
        if (!GetCursorPos(out cur))
        {
            cur.X = -9999;
            cur.Y = -9999;
        }
        cursorX = cur.X;
        cursorY = cur.Y;

        using (var g = Graphics.FromImage(bitmap))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;

            if (drawGrid)
            {
                int step = bitmap.Width >= 1400 ? 100 : 100;
                using (var gridPen = new Pen(Color.FromArgb(46, 14, 165, 233), 1f))
                using (var labelBg = new SolidBrush(Color.FromArgb(165, 15, 23, 42)))
                using (var labelFg = new SolidBrush(Color.FromArgb(245, 186, 230, 253)))
                using (var font = new Font("Consolas", 8f, FontStyle.Bold))
                {
                    int firstX = ((originX + step - 1) / step) * step;
                    for (int sx = firstX; sx < originX + bitmap.Width; sx += step)
                    {
                        int lx = sx - originX;
                        if (lx <= 18 || lx >= bitmap.Width - 18) continue;
                        g.DrawLine(gridPen, lx, 0, lx, bitmap.Height);
                        string txt = sx.ToString();
                        var sz = g.MeasureString(txt, font);
                        g.FillRectangle(labelBg, lx - sz.Width / 2f - 2, 2, sz.Width + 4, sz.Height);
                        g.DrawString(txt, font, labelFg, lx - sz.Width / 2f, 2);
                    }
                    int firstY = ((originY + step - 1) / step) * step;
                    for (int sy = firstY; sy < originY + bitmap.Height; sy += step)
                    {
                        int ly = sy - originY;
                        if (ly <= 18 || ly >= bitmap.Height - 18) continue;
                        g.DrawLine(gridPen, 0, ly, bitmap.Width, ly);
                        string txt = sy.ToString();
                        var sz = g.MeasureString(txt, font);
                        g.FillRectangle(labelBg, 2, ly - sz.Height / 2f - 1, sz.Width + 4, sz.Height);
                        g.DrawString(txt, font, labelFg, 4, ly - sz.Height / 2f);
                    }
                }
            }

            if (drawCursor && cur.X >= originX && cur.X < originX + bitmap.Width && cur.Y >= originY && cur.Y < originY + bitmap.Height)
            {
                int cx = cur.X - originX;
                int cy = cur.Y - originY;
                using (var ringPen = new Pen(Color.FromArgb(235, 239, 68, 68), 2.5f))
                using (var innerPen = new Pen(Color.White, 1.5f))
                {
                    g.DrawEllipse(ringPen, cx - 10, cy - 10, 20, 20);
                    g.DrawLine(ringPen, cx - 16, cy, cx - 5, cy);
                    g.DrawLine(ringPen, cx + 5, cy, cx + 16, cy);
                    g.DrawLine(ringPen, cx, cy - 16, cx, cy - 5);
                    g.DrawLine(ringPen, cx, cy + 5, cx, cy + 16);
                    g.DrawEllipse(innerPen, cx - 2, cy - 2, 4, 4);
                }
            }
        }
    }

    public static string BitmapToBase64WithSize(Bitmap bitmap, int maxWidth, string format, int jpegQuality, out int outWidth, out int outHeight, out string sha256)
    {
        Bitmap output = bitmap;
        Bitmap resized = null;
        try
        {
            if (maxWidth > 0 && bitmap.Width > maxWidth)
            {
                int targetHeight = Math.Max(1, (int)Math.Round((double)bitmap.Height * maxWidth / bitmap.Width));
                resized = new Bitmap(maxWidth, targetHeight, PixelFormat.Format32bppArgb);
                using (var g = Graphics.FromImage(resized))
                {
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.DrawImage(bitmap, 0, 0, maxWidth, targetHeight);
                }
                output = resized;
            }
            outWidth = output.Width;
            outHeight = output.Height;
            using (var stream = new MemoryStream())
            {
                if (string.Equals(format, "jpeg", StringComparison.OrdinalIgnoreCase))
                {
                    ImageCodecInfo jpgEncoder = null;
                    foreach (var codec in ImageCodecInfo.GetImageDecoders())
                    {
                        if (codec.FormatID == ImageFormat.Jpeg.Guid) { jpgEncoder = codec; break; }
                    }
                    if (jpgEncoder != null)
                    {
                        using (var ep = new EncoderParameters(1))
                        {
                            ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)Math.Max(30, Math.Min(95, jpegQuality)));
                            output.Save(stream, jpgEncoder, ep);
                        }
                    }
                    else
                    {
                        output.Save(stream, ImageFormat.Jpeg);
                    }
                }
                else
                {
                    output.Save(stream, ImageFormat.Png);
                }
                var bytes = stream.ToArray();
                using (var hasher = SHA256.Create())
                {
                    var hash = hasher.ComputeHash(bytes);
                    sha256 = BitConverter.ToString(hash).Replace("-", "").ToLowerInvariant().Substring(0, 16);
                }
                return Convert.ToBase64String(bytes);
            }
        }
        finally
        {
            if (resized != null) resized.Dispose();
        }
    }

    public static string BitmapToBase64(Bitmap bitmap, int maxWidth, out string sha256)
    {
        int w, h;
        return BitmapToBase64WithSize(bitmap, maxWidth, "png", 85, out w, out h, out sha256);
    }

    public static string CaptureRegion(int x, int y, int width, int height, int maxWidth, out string sha256)
    {
        sha256 = "";
        if (width <= 0 || height <= 0) return "";
        using (var bitmap = CaptureBitmap(x, y, width, height))
        {
            return BitmapToBase64(bitmap, maxWidth, out sha256);
        }
    }

    public static string CaptureRegionAnnotated(int x, int y, int width, int height, int maxWidth, bool showGrid, bool showCursor, string format, int jpegQuality, out int outWidth, out int outHeight, out int cursorX, out int cursorY, out string sha256)
    {
        sha256 = "";
        outWidth = 0;
        outHeight = 0;
        cursorX = 0;
        cursorY = 0;
        if (width <= 0 || height <= 0) return "";
        using (var bitmap = CaptureBitmap(x, y, width, height))
        {
            DrawCalibrationGridAndCursor(bitmap, x, y, showGrid, showCursor, out cursorX, out cursorY);
            return BitmapToBase64WithSize(bitmap, maxWidth, format, jpegQuality, out outWidth, out outHeight, out sha256);
        }
    }

    public static string RenderSetOfMarkPng(
        int capX, int capY, int capW, int capH, int maxWidth,
        int[] ids, int[] lefts, int[] tops, int[] widths, int[] heights, int[] sources,
        out string sha256)
    {
        sha256 = "";
        using (var bitmap = CaptureBitmap(capX, capY, capW, capH))
        {
            using (var g = Graphics.FromImage(bitmap))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
                using (var penUia = new Pen(Color.FromArgb(220, 2, 132, 199), 2f))
                using (var penOcr = new Pen(Color.FromArgb(220, 124, 58, 237), 2f))
                using (var brushUia = new SolidBrush(Color.FromArgb(232, 2, 132, 199)))
                using (var brushOcr = new SolidBrush(Color.FromArgb(232, 124, 58, 237)))
                using (var textBrush = new SolidBrush(Color.White))
                using (var font = new Font("Segoe UI", 9.5f, FontStyle.Bold))
                {
                    int n = ids != null ? ids.Length : 0;
                    for (int i = 0; i < n; i++)
                    {
                        int rx = lefts[i] - capX;
                        int ry = tops[i] - capY;
                        int rw = Math.Max(4, widths[i]);
                        int rh = Math.Max(4, heights[i]);
                        bool isOcr = sources[i] == 1;
                        g.DrawRectangle(isOcr ? penOcr : penUia, rx, ry, rw, rh);
                        string label = ids[i].ToString();
                        var sz = g.MeasureString(label, font);
                        int bw = Math.Max(18, (int)Math.Ceiling(sz.Width) + 5);
                        int bh = Math.Max(16, (int)Math.Ceiling(sz.Height));
                        int bx = Math.Max(0, Math.Min(capW - bw, rx));
                        int by = Math.Max(0, ry - bh);
                        g.FillRectangle(isOcr ? brushOcr : brushUia, bx, by, bw, bh);
                        g.DrawString(label, font, textBrush, bx + 2, by);
                    }
                }
            }
            return BitmapToBase64(bitmap, maxWidth, out sha256);
        }
    }

    public static string StitchDualWindowsPng(
        int ax, int ay, int aw, int ah, string titleA,
        int bx, int by, int bw, int bh, string titleB,
        int maxWidth, out string sha256)
    {
        sha256 = "";
        int headerH = 28;
        int gap = 12;
        int outW = Math.Max(1, aw) + Math.Max(1, bw) + gap;
        int outH = headerH + Math.Max(Math.Max(1, ah), Math.Max(1, bh));
        using (var bmpA = CaptureBitmap(ax, ay, Math.Max(1, aw), Math.Max(1, ah)))
        using (var bmpB = CaptureBitmap(bx, by, Math.Max(1, bw), Math.Max(1, bh)))
        using (var canvas = new Bitmap(outW, outH, PixelFormat.Format32bppArgb))
        {
            using (var g = Graphics.FromImage(canvas))
            {
                g.Clear(Color.FromArgb(241, 245, 249));
                g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
                using (var barA = new SolidBrush(Color.FromArgb(2, 132, 199)))
                using (var barB = new SolidBrush(Color.FromArgb(79, 70, 229)))
                using (var white = new SolidBrush(Color.White))
                using (var font = new Font("Segoe UI", 10f, FontStyle.Bold))
                {
                    g.FillRectangle(barA, 0, 0, aw, headerH);
                    g.DrawString("WINDOW A (@aN): " + (titleA ?? ""), font, white, 8, 5);
                    g.DrawImage(bmpA, 0, headerH, aw, ah);

                    g.FillRectangle(barB, aw + gap, 0, bw, headerH);
                    g.DrawString("WINDOW B (@bN): " + (titleB ?? ""), font, white, aw + gap + 8, 5);
                    g.DrawImage(bmpB, aw + gap, headerH, bw, bh);
                }
            }
            return BitmapToBase64(canvas, maxWidth, out sha256);
        }
    }

    public static void SendUnicodeText(string value)
    {
        if (string.IsNullOrEmpty(value)) return;
        const int chunkChars = 48;
        int structSize = Marshal.SizeOf(typeof(INPUT));
        for (int offset = 0; offset < value.Length; offset += chunkChars)
        {
            int count = Math.Min(chunkChars, value.Length - offset);
            var batch = new INPUT[count * 2];
            for (int i = 0; i < count; i++)
            {
                char ch = value[offset + i];
                batch[i * 2] = new INPUT { Type = INPUT_KEYBOARD, Union = new INPUTUNION { Keyboard = new KEYBDINPUT { Scan = ch, Flags = KEYEVENTF_UNICODE } } };
                batch[i * 2 + 1] = new INPUT { Type = INPUT_KEYBOARD, Union = new INPUTUNION { Keyboard = new KEYBDINPUT { Scan = ch, Flags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP } } };
            }
            SendInput((uint)batch.Length, batch, structSize);
            if (offset + chunkChars < value.Length) Thread.Sleep(3);
        }
    }

    public static void SendVirtualKey(ushort value, bool keyUp)
    {
        var input = new INPUT { Type = INPUT_KEYBOARD, Union = new INPUTUNION { Keyboard = new KEYBDINPUT { Vk = value, Flags = keyUp ? KEYEVENTF_KEYUP : 0 } } };
        SendInput(1, new[] { input }, Marshal.SizeOf(typeof(INPUT)));
    }
}

public class SutradharHudForm : Form
{
    private string _label = "";
    private System.Windows.Forms.Timer _hideTimer;

    protected override bool ShowWithoutActivation { get { return true; } }

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= 0x00000008; // WS_EX_TOPMOST
            cp.ExStyle |= 0x00000020; // WS_EX_TRANSPARENT (click-through)
            cp.ExStyle |= 0x00000080; // WS_EX_TOOLWINDOW
            cp.ExStyle |= 0x08000000; // WS_EX_NOACTIVATE
            return cp;
        }
    }

    public SutradharHudForm()
    {
        this.FormBorderStyle = FormBorderStyle.None;
        this.StartPosition = FormStartPosition.Manual;
        this.ShowInTaskbar = false;
        this.TopMost = true;
        this.Opacity = 0.92;
        this.BackColor = Color.FromArgb(15, 23, 42);
        this.Width = 420;
        this.Height = 36;
        this.DoubleBuffered = true;
        _hideTimer = new System.Windows.Forms.Timer();
        _hideTimer.Interval = 3500;
        _hideTimer.Tick += (s, e) => { _hideTimer.Stop(); this.Hide(); };
    }

    public void UpdateHud(string text, int durationMs)
    {
        _label = text ?? "";
        var wa = Screen.PrimaryScreen.WorkingArea;
        int w = Math.Max(260, Math.Min(540, (_label.Length * 7) + 96));
        this.Width = w;
        this.Location = new Point(wa.X + (wa.Width - w) / 2, wa.Y + 14);
        this.Invalidate();
        if (!this.Visible) this.Show();
        _hideTimer.Stop();
        _hideTimer.Interval = Math.Max(800, Math.Min(15000, durationMs));
        _hideTimer.Start();
    }

    public void HideHud()
    {
        _hideTimer.Stop();
        if (this.Visible) this.Hide();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
        using (var border = new Pen(Color.FromArgb(56, 189, 248), 1.5f))
        using (var dot = new SolidBrush(Color.FromArgb(56, 189, 248)))
        using (var titleBrush = new SolidBrush(Color.FromArgb(125, 211, 252)))
        using (var textBrush = new SolidBrush(Color.White))
        using (var fontBold = new Font("Segoe UI", 8.5f, FontStyle.Bold))
        using (var fontReg = new Font("Segoe UI", 9f, FontStyle.Regular))
        {
            g.DrawRectangle(border, 1, 1, this.Width - 2, this.Height - 2);
            g.FillEllipse(dot, 12, 13, 9, 9);
            g.DrawString("AGENT", fontBold, titleBrush, 26, 10);
            g.DrawString(_label, fontReg, textBrush, 74, 9);
        }
    }
}

public static class SutradharHud
{
    private static SutradharHudForm _form;
    private static readonly object _lock = new object();

    private static void EnsureStarted()
    {
        lock (_lock)
        {
            if (_form != null && !_form.IsDisposed) return;
            var ready = new ManualResetEventSlim(false);
            var t = new Thread(() =>
            {
                _form = new SutradharHudForm();
                var h = _form.Handle;
                ready.Set();
                Application.Run();
            });
            t.SetApartmentState(ApartmentState.STA);
            t.IsBackground = true;
            t.Start();
            ready.Wait(1500);
        }
    }

    public static void Show(string text, int durationMs)
    {
        try
        {
            EnsureStarted();
            if (_form != null && !_form.IsDisposed)
            {
                _form.BeginInvoke((Action)(() => _form.UpdateHud(text, durationMs)));
            }
        }
        catch { }
    }

    public static void Hide()
    {
        try
        {
            if (_form != null && !_form.IsDisposed)
            {
                _form.BeginInvoke((Action)(() => _form.HideHud()));
            }
        }
        catch { }
    }
}
"@ | Out-Null

# CRITICAL: Enable Per-Monitor DPI Awareness V2 immediately so UIA rects, Win32 rects,
# CopyFromScreen screenshots, WinRT OCR word boxes, and cursor clicks are 1:1 physical pixels.
[SutradharWin32]::EnablePerMonitorDpiAwareness()

# Load WinRT OCR types cleanly (offline native Windows 10/11 OCR)
$script:WinRtOcrAvailable = $false
try {
    [void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
    [void][Windows.Storage.FileAccessMode, Windows.Storage, ContentType = WindowsRuntime]
    [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
    [void][Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
    [void][Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType = WindowsRuntime]
    [void][Windows.Media.Ocr.OcrResult, Windows.Media.Ocr, ContentType = WindowsRuntime]
    $script:AsTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    })[0]
    $script:OcrEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if ($null -ne $script:OcrEngine -and $null -ne $script:AsTaskGeneric) {
        $script:WinRtOcrAvailable = $true
    }
} catch {
    $script:WinRtOcrAvailable = $false
}

function Await-WinRT($winRtOp, [Type]$resultType) {
    $task = $script:AsTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($winRtOp))
    $task.Wait(-1) | Out-Null
    return $task.Result
}

function Invoke-WinRtOcr([int]$x, [int]$y, [int]$width, [int]$height) {
    if (-not $script:WinRtOcrAvailable) {
        throw "Native Windows WinRT OCR engine is unavailable on this system."
    }
    $tmpPath = Join-Path ([System.IO.Path]::GetTempPath()) ("sutradhar_ocr_" + [Guid]::NewGuid().ToString("N") + ".png")
    $bitmap = $null
    $stream = $null
    try {
        $bitmap = [SutradharWin32]::CaptureBitmap($x, $y, $width, $height)
        $bitmap.Save($tmpPath, [System.Drawing.Imaging.ImageFormat]::Png)
        $bitmap.Dispose()
        $bitmap = $null

        $file = Await-WinRT ([Windows.Storage.StorageFile]::GetFileFromPathAsync($tmpPath)) ([Windows.Storage.StorageFile])
        $stream = Await-WinRT ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        $decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $softBmp = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $ocrResult = Await-WinRT ($script:OcrEngine.RecognizeAsync($softBmp)) ([Windows.Media.Ocr.OcrResult])

        $lines = New-Object System.Collections.Generic.List[object]
        foreach ($line in $ocrResult.Lines) {
            $minX = [int]::MaxValue; $minY = [int]::MaxValue; $maxX = 0; $maxY = 0
            $words = New-Object System.Collections.Generic.List[object]
            foreach ($w in $line.Words) {
                $r = $w.BoundingRect
                $wx = $x + [int][Math]::Round($r.X)
                $wy = $y + [int][Math]::Round($r.Y)
                $ww = [int][Math]::Round($r.Width)
                $wh = [int][Math]::Round($r.Height)
                if ($wx -lt $minX) { $minX = $wx }
                if ($wy -lt $minY) { $minY = $wy }
                if (($wx + $ww) -gt $maxX) { $maxX = $wx + $ww }
                if (($wy + $wh) -gt $maxY) { $maxY = $wy + $wh }
                $words.Add([ordered]@{
                    text = [string]$w.Text
                    bounds = [ordered]@{ x = $wx; y = $wy; width = $ww; height = $wh }
                    x = [int]($wx + ($ww / 2))
                    y = [int]($wy + ($wh / 2))
                })
            }
            $lw = if ($maxX -gt $minX) { $maxX - $minX } else { 0 }
            $lh = if ($maxY -gt $minY) { $maxY - $minY } else { 0 }
            $lines.Add([ordered]@{
                text = [string]$line.Text
                bounds = [ordered]@{ x = $minX; y = $minY; width = $lw; height = $lh }
                x = [int]($minX + ($lw / 2))
                y = [int]($minY + ($lh / 2))
                words = $words.ToArray()
            })
        }
        return [ordered]@{
            text = [string]$ocrResult.Text
            lineCount = $lines.Count
            lines = $lines.ToArray()
        }
    } finally {
        if ($null -ne $bitmap) { try { $bitmap.Dispose() } catch {} }
        if ($null -ne $stream) { try { $stream.Dispose() } catch {} }
        if (Test-Path $tmpPath) { try { Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue } catch {} }
    }
}

$TreeScopeChildren = [System.Windows.Automation.TreeScope]::Children
$TrueCondition = [System.Windows.Automation.Condition]::TrueCondition
$maxNodes = 400

function RectToObject($rect) {
    if ($null -eq $rect) { return $null }
    if ([double]::IsInfinity($rect.X) -or [double]::IsInfinity($rect.Y) -or [double]::IsInfinity($rect.Width) -or [double]::IsInfinity($rect.Height)) { return $null }
    return [ordered]@{
        x = [int]$rect.X
        y = [int]$rect.Y
        width = [int]$rect.Width
        height = [int]$rect.Height
    }
}

function Get-WindowBounds([IntPtr]$handle) {
    $rect = New-Object SutradharWin32+RECT
    if (-not [SutradharWin32]::GetWindowRect($handle, [ref]$rect)) { return $null }
    return [ordered]@{
        x = [int]$rect.Left
        y = [int]$rect.Top
        width = [int]($rect.Right - $rect.Left)
        height = [int]($rect.Bottom - $rect.Top)
    }
}

function Get-ProcessNameSafe([int]$processId) {
    try { return (Get-Process -Id $processId -ErrorAction Stop).ProcessName } catch { return "" }
}

function Get-WindowId($handle) { return [string]$handle }

function Resolve-Window($value) {
    $handle = [SutradharWin32]::FindBestWindow([string]$value)
    if ($handle -eq [IntPtr]::Zero) { throw "Desktop window not found: $value" }
    return $handle
}

function Get-Windows {
    $raw = [SutradharWin32]::ListVisibleWindows()
    $items = New-Object System.Collections.Generic.List[object]
    foreach ($w in $raw) {
        $items.Add([ordered]@{
            id = [string]$w.id
            title = [string]$w.title
            className = [string]$w.className
            processId = [int]$w.processId
            processName = [string]$w.processName
            bounds = [ordered]@{ x = [int]$w.x; y = [int]$w.y; width = [int]$w.width; height = [int]$w.height }
            focused = [bool]$w.focused
            minimized = [bool]$w.minimized
            maximized = [bool]$w.maximized
        })
    }
    return $items.ToArray()
}

function Get-ScreenInfo {
    $screens = @()
    $idx = 0
    foreach ($s in [System.Windows.Forms.Screen]::AllScreens) {
        $screens += [ordered]@{
            index = $idx
            deviceName = $s.DeviceName
            primary = [bool]$s.Primary
            bounds = [ordered]@{ x = [int]$s.Bounds.X; y = [int]$s.Bounds.Y; width = [int]$s.Bounds.Width; height = [int]$s.Bounds.Height }
            workingArea = [ordered]@{ x = [int]$s.WorkingArea.X; y = [int]$s.WorkingArea.Y; width = [int]$s.WorkingArea.Width; height = [int]$s.WorkingArea.Height }
        }
        $idx++
    }
    $cursor = New-Object SutradharWin32+POINT
    [SutradharWin32]::GetCursorPos([ref]$cursor) | Out-Null
    $fg = [SutradharWin32]::GetForegroundWindow()
    $fgPid = 0
    [SutradharWin32]::GetWindowThreadProcessId($fg, [ref]$fgPid) | Out-Null
    $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
    return [ordered]@{
        virtualScreen = [ordered]@{ x = [int]$vs.X; y = [int]$vs.Y; width = [int]$vs.Width; height = [int]$vs.Height }
        cursor = [ordered]@{ x = [int]$cursor.X; y = [int]$cursor.Y }
        screens = $screens
        ocrAvailable = $script:WinRtOcrAvailable
        foregroundWindow = [ordered]@{
            id = [string]$fg
            title = [SutradharWin32]::WindowText($fg)
            processName = Get-ProcessNameSafe ([int]$fgPid)
            bounds = Get-WindowBounds $fg
        }
    }
}

function PatternActions($element) {
    $actions = New-Object System.Collections.Generic.List[string]
    foreach ($pattern in @(
        [System.Windows.Automation.InvokePattern]::Pattern,
        [System.Windows.Automation.ValuePattern]::Pattern,
        [System.Windows.Automation.SelectionItemPattern]::Pattern,
        [System.Windows.Automation.ExpandCollapsePattern]::Pattern,
        [System.Windows.Automation.TogglePattern]::Pattern,
        [System.Windows.Automation.ScrollItemPattern]::Pattern,
        [System.Windows.Automation.RangeValuePattern]::Pattern
    )) {
        try {
            $value = $null
            if ($element.TryGetCurrentPattern($pattern, [ref]$value)) { $actions.Add($pattern.ProgrammaticName) }
        } catch {}
    }
    return @($actions)
}

function Get-Node($element, [int[]]$path, [int]$depth, [System.Collections.Generic.List[object]]$nodes) {
    if ($nodes.Count -ge $maxNodes -or $depth -gt 6) { return }
    try {
        $current = $element.Current
        $name = [string]$current.Name
        $role = [string]$current.ControlType.ProgrammaticName
        $value = ""
        try {
            $valuePattern = $null
            if ($element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valuePattern)) {
                $value = [string]$valuePattern.Current.Value
            }
        } catch {}
        $actions = PatternActions $element
        if (-not [string]::IsNullOrWhiteSpace($name) -or -not [string]::IsNullOrWhiteSpace($value) -or $actions.Count -gt 0) {
            $nodes.Add([ordered]@{
                path = @($path)
                name = $name
                role = $role
                value = $value
                automationId = [string]$current.AutomationId
                enabled = [bool]$current.IsEnabled
                bounds = RectToObject $current.BoundingRectangle
                actions = @($actions)
            })
        }
        $children = $element.FindAll($TreeScopeChildren, $TrueCondition)
        for ($index = 0; $index -lt $children.Count; $index++) {
            if ($nodes.Count -ge $maxNodes) { break }
            Get-Node $children.Item($index), (@($path) + $index), ($depth + 1), $nodes
        }
    } catch {}
}

function Observe-Window($handle, [bool]$includeScreenshot, [bool]$includeOcr = $false) {
    $rawNodes = [SutradharWin32]::WalkUiaTree($handle, 320, 18, 1800)
    $nodes = New-Object System.Collections.Generic.List[object]
    foreach ($n in $rawNodes) {
        $nodes.Add([ordered]@{
            path = @($n.path)
            name = [string]$n.name
            role = [string]$n.role
            value = [string]$n.value
            automationId = [string]$n.automationId
            helpText = [string]$n.helpText
            acceleratorKey = [string]$n.acceleratorKey
            enabled = [bool]$n.enabled
            offscreen = [bool]$n.offscreen
            hasFocus = [bool]$n.hasFocus
            toggleState = [string]$n.toggleState
            selected = [bool]$n.selected
            bounds = [ordered]@{ x = [int]$n.x; y = [int]$n.y; width = [int]$n.width; height = [int]$n.height }
            clickPoint = [ordered]@{ x = [int]$n.clickX; y = [int]$n.clickY }
            actions = @($n.actions)
        })
    }

    $bounds = Get-WindowBounds $handle
    $screenshot = $null
    if ($includeScreenshot -and $null -ne $bounds -and $bounds.width -gt 0 -and $bounds.height -gt 0) {
        $sha = ""
        $data = [SutradharWin32]::CaptureRegion($bounds.x, $bounds.y, $bounds.width, $bounds.height, 1440, [ref]$sha)
        if (-not [string]::IsNullOrWhiteSpace($data)) {
            $screenshot = [ordered]@{ data = $data; mime = "image/png"; filename = "desktop.png"; hash = $sha }
        }
    }

    $ocrData = $null
    $shouldOcr = ($includeOcr -or $nodes.Count -lt 10) -and $script:WinRtOcrAvailable -and $null -ne $bounds -and $bounds.width -gt 40 -and $bounds.height -gt 40
    if ($shouldOcr) {
        try {
            $ocrData = Invoke-WinRtOcr $bounds.x $bounds.y $bounds.width $bounds.height
        } catch {}
    }

    $focusedDto = [SutradharWin32]::GetFocusedControlInfo()
    $focusedControl = if ($null -ne $focusedDto) {
        [ordered]@{
            name = [string]$focusedDto.name
            role = [string]$focusedDto.role
            value = [string]$focusedDto.value
            automationId = [string]$focusedDto.automationId
            x = [int]$focusedDto.clickX
            y = [int]$focusedDto.clickY
        }
    } else { $null }

    $pidOut = 0
    [SutradharWin32]::GetWindowThreadProcessId($handle, [ref]$pidOut) | Out-Null
    return [ordered]@{
        window = [ordered]@{
            id = [string]$handle
            title = [SutradharWin32]::WindowText($handle)
            className = [SutradharWin32]::WindowClass($handle)
            processId = [int]$pidOut
            processName = Get-ProcessNameSafe ([int]$pidOut)
            bounds = $bounds
            focused = ($handle -eq [SutradharWin32]::GetForegroundWindow())
        }
        focusedControl = $focusedControl
        nodes = @($nodes.ToArray())
        ocr = $ocrData
        screenshot = $screenshot
    }
}

function Compute-IoU($a, $b) {
    $x1 = [Math]::Max($a.x, $b.x)
    $y1 = [Math]::Max($a.y, $b.y)
    $x2 = [Math]::Min($a.x + $a.width, $b.x + $b.width)
    $y2 = [Math]::Min($a.y + $a.height, $b.y + $b.height)
    if ($x2 -le $x1 -or $y2 -le $y1) { return 0.0 }
    $inter = ($x2 - $x1) * ($y2 - $y1)
    $areaA = $a.width * $a.height
    $areaB = $b.width * $b.height
    $union = $areaA + $areaB - $inter
    if ($union -le 0) { return 0.0 }
    return [double]$inter / [double]$union
}

function Resolve-CaptureRect($request) {
    if ($null -ne $request.x -and $null -ne $request.y -and $null -ne $request.width -and $null -ne $request.height) {
        return [ordered]@{ x = [int]$request.x; y = [int]$request.y; width = [int]$request.width; height = [int]$request.height; handle = [IntPtr]::Zero }
    }
    if (-not [string]::IsNullOrWhiteSpace([string]$request.window)) {
        $handle = Resolve-Window $request.window
        $bounds = Get-WindowBounds $handle
        if ($null -eq $bounds -or $bounds.width -le 0 -or $bounds.height -le 0) { throw "Could not measure target window bounds" }
        return [ordered]@{ x = $bounds.x; y = $bounds.y; width = $bounds.width; height = $bounds.height; handle = $handle }
    }
    if ([bool]$request.allScreens) {
        $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
        return [ordered]@{ x = [int]$vs.X; y = [int]$vs.Y; width = [int]$vs.Width; height = [int]$vs.Height; handle = [IntPtr]::Zero }
    }
    $screens = [System.Windows.Forms.Screen]::AllScreens
    $idx = if ($null -ne $request.screenIndex) { [int]$request.screenIndex } else { 0 }
    $targetScreen = if ($idx -ge 0 -and $idx -lt $screens.Length) { $screens[$idx] } else { [System.Windows.Forms.Screen]::PrimaryScreen }
    return [ordered]@{
        x = [int]$targetScreen.Bounds.X
        y = [int]$targetScreen.Bounds.Y
        width = [int]$targetScreen.Bounds.Width
        height = [int]$targetScreen.Bounds.Height
        handle = [SutradharWin32]::GetForegroundWindow()
    }
}

function Capture-SetOfMark($request) {
    $cap = Resolve-CaptureRect $request
    $maxW = if ($null -ne $request.maxWidth) { [int]$request.maxWidth } else { 1440 }
    $includeOcr = if ($null -ne $request.includeOcr) { [bool]$request.includeOcr } else { $true }
    $marks = New-Object System.Collections.Generic.List[object]

    # 1. Collect interactive UIA controls inside capture bounds
    if ($cap.handle -ne [IntPtr]::Zero) {
        try {
            $obs = Observe-Window $cap.handle $false
            foreach ($n in $obs.nodes) {
                $b = $n.bounds
                if ($null -eq $b -or $b.width -lt 6 -or $b.height -lt 6) { continue }
                if ($b.width -gt ($cap.width * 0.95) -and $b.height -gt ($cap.height * 0.95)) { continue }
                if ($b.x -lt ($cap.x - 4) -or $b.y -lt ($cap.y - 4) -or ($b.x + $b.width) -gt ($cap.x + $cap.width + 4) -or ($b.y + $b.height) -gt ($cap.y + $cap.height + 4)) { continue }
                $hasAction = ($n.actions.Count -gt 0) -or ($n.role -match "Button|Edit|ComboBox|CheckBox|RadioButton|MenuItem|TabItem|Hyperlink|ListItem|TreeItem")
                if (-not $hasAction -and [string]::IsNullOrWhiteSpace($n.name)) { continue }
                $marks.Add([ordered]@{
                    source = "uia"
                    role = [string]$n.role
                    text = if (-not [string]::IsNullOrWhiteSpace($n.name)) { [string]$n.name } else { [string]$n.value }
                    bounds = $b
                    x = [int]($b.x + ($b.width / 2))
                    y = [int]($b.y + ($b.height / 2))
                    path = $n.path
                })
                if ($marks.Count -ge 75) { break }
            }
        } catch {}
    }

    # 2. Fuse native WinRT OCR text anchors (deduplicating against UIA via IoU > 0.55)
    if ($includeOcr -and $script:WinRtOcrAvailable -and $marks.Count -lt 110) {
        try {
            $ocr = Invoke-WinRtOcr $cap.x $cap.y $cap.width $cap.height
            foreach ($line in $ocr.lines) {
                if ($marks.Count -ge 110) { break }
                $b = $line.bounds
                if ($null -eq $b -or $b.width -lt 4 -or $b.height -lt 4) { continue }
                $dup = $false
                foreach ($existing in $marks) {
                    if ((Compute-IoU $existing.bounds $b) -gt 0.55) { $dup = $true; break }
                }
                if (-not $dup) {
                    $marks.Add([ordered]@{
                        source = "ocr"
                        role = "Text"
                        text = [string]$line.text
                        bounds = $b
                        x = [int]$line.x
                        y = [int]$line.y
                        path = $null
                    })
                }
            }
        } catch {}
    }

    $ids = New-Object int[] $marks.Count
    $lefts = New-Object int[] $marks.Count
    $tops = New-Object int[] $marks.Count
    $widths = New-Object int[] $marks.Count
    $heights = New-Object int[] $marks.Count
    $sources = New-Object int[] $marks.Count
    $finalMarks = New-Object System.Collections.Generic.List[object]

    for ($i = 0; $i -lt $marks.Count; $i++) {
        $m = $marks[$i]
        $num = $i + 1
        $ids[$i] = $num
        $lefts[$i] = [int]$m.bounds.x
        $tops[$i] = [int]$m.bounds.y
        $widths[$i] = [int]$m.bounds.width
        $heights[$i] = [int]$m.bounds.height
        $sources[$i] = if ($m.source -eq "ocr") { 1 } else { 0 }
        $finalMarks.Add([ordered]@{
            id = $num
            ref = "@m$num"
            source = $m.source
            role = $m.role
            text = $m.text
            bounds = $m.bounds
            x = $m.x
            y = $m.y
            path = $m.path
        })
    }

    $sha = ""
    $png = [SutradharWin32]::RenderSetOfMarkPng($cap.x, $cap.y, $cap.width, $cap.height, $maxW, $ids, $lefts, $tops, $widths, $heights, $sources, [ref]$sha)
    return [ordered]@{
        data = $png
        mime = "image/png"
        hash = $sha
        x = $cap.x
        y = $cap.y
        width = $cap.width
        height = $cap.height
        markCount = $finalMarks.Count
        marks = $finalMarks.ToArray()
    }
}

function Arrange-Windows($request) {
    $winNames = @($request.windows)
    if ($winNames.Count -eq 0) { throw "windows array is required" }
    $layout = if ($request.layout) { ([string]$request.layout).ToLowerInvariant() } else { "side_by_side" }
    $screens = [System.Windows.Forms.Screen]::AllScreens
    $idx = if ($null -ne $request.screenIndex) { [int]$request.screenIndex } else { 0 }
    $screen = if ($idx -ge 0 -and $idx -lt $screens.Length) { $screens[$idx] } else { [System.Windows.Forms.Screen]::PrimaryScreen }
    $wa = $screen.WorkingArea
    $wx = [int]$wa.X; $wy = [int]$wa.Y; $ww = [int]$wa.Width; $wh = [int]$wa.Height

    $slots = @()
    switch ($layout) {
        "side_by_side" {
            $half = [int][Math]::Floor($ww / 2)
            $slots = @(
                @{ x = $wx; y = $wy; w = $half; h = $wh },
                @{ x = $wx + $half; y = $wy; w = $ww - $half; h = $wh }
            )
        }
        "left_right_60_40" {
            $leftW = [int][Math]::Floor($ww * 0.6)
            $slots = @(
                @{ x = $wx; y = $wy; w = $leftW; h = $wh },
                @{ x = $wx + $leftW; y = $wy; w = $ww - $leftW; h = $wh }
            )
        }
        "left_right_40_60" {
            $leftW = [int][Math]::Floor($ww * 0.4)
            $slots = @(
                @{ x = $wx; y = $wy; w = $leftW; h = $wh },
                @{ x = $wx + $leftW; y = $wy; w = $ww - $leftW; h = $wh }
            )
        }
        "top_bottom" {
            $halfH = [int][Math]::Floor($wh / 2)
            $slots = @(
                @{ x = $wx; y = $wy; w = $ww; h = $halfH },
                @{ x = $wx; y = $wy + $halfH; w = $ww; h = $wh - $halfH }
            )
        }
        "triple_columns" {
            $col = [int][Math]::Floor($ww / 3)
            $slots = @(
                @{ x = $wx; y = $wy; w = $col; h = $wh },
                @{ x = $wx + $col; y = $wy; w = $col; h = $wh },
                @{ x = $wx + ($col * 2); y = $wy; w = $ww - ($col * 2); h = $wh }
            )
        }
        "quad_grid" {
            $hw = [int][Math]::Floor($ww / 2)
            $hh = [int][Math]::Floor($wh / 2)
            $slots = @(
                @{ x = $wx; y = $wy; w = $hw; h = $hh },
                @{ x = $wx + $hw; y = $wy; w = $ww - $hw; h = $hh },
                @{ x = $wx; y = $wy + $hh; w = $hw; h = $wh - $hh },
                @{ x = $wx + $hw; y = $wy + $hh; w = $ww - $hw; h = $wh - $hh }
            )
        }
        default { throw "Unsupported workspace layout: $layout" }
    }

    $arranged = New-Object System.Collections.Generic.List[object]
    $count = [Math]::Min($winNames.Count, $slots.Count)
    for ($i = 0; $i -lt $count; $i++) {
        $handle = Resolve-Window $winNames[$i]
        $slot = $slots[$i]
        [SutradharWin32]::MoveWindowFlush($handle, $slot.x, $slot.y, $slot.w, $slot.h)
        [SutradharWin32]::SetForegroundWindow($handle) | Out-Null
        $arranged.Add([ordered]@{
            index = $i
            id = Get-WindowId $handle
            title = [SutradharWin32]::WindowText($handle)
            bounds = Get-WindowBounds $handle
        })
    }
    return [ordered]@{ layout = $layout; screenIndex = $idx; arranged = $arranged.ToArray() }
}

function Extract-WindowText($handle, $path) {
    $element = if ($null -ne $path) { Resolve-Element $handle $path } else { [System.Windows.Automation.AutomationElement]::FromHandle($handle) }
    if ($null -eq $element) { throw "Target element/window is not accessible" }
    $valPattern = $null
    if ($element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valPattern)) {
        return [string]$valPattern.Current.Value
    }
    $txtPattern = $null
    if ($element.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$txtPattern)) {
        return [string]$txtPattern.DocumentRange.GetText(-1)
    }
    # Search first edit/document descendant with ValuePattern or TextPattern
    $docCond = New-Object System.Windows.Automation.OrCondition(
        (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Document)),
        (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit))
    )
    $child = $element.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $docCond)
    if ($null -ne $child) {
        if ($child.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$txtPattern)) {
            return [string]$txtPattern.DocumentRange.GetText(-1)
        }
        if ($child.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valPattern)) {
            return [string]$valPattern.Current.Value
        }
    }
    return ""
}

function Resolve-Element($handle, $path) {
    $intPath = @()
    foreach ($p in @($path)) { $intPath += [int]$p }
    $el = [SutradharWin32]::ResolveUiaPath($handle, [int[]]$intPath)
    if ($null -eq $el) { throw "The desktop target is stale" }
    return $el
}

function Invoke-Element($element, [string]$button = "left", [int]$clickCount = 1, [string]$speed = "human", [bool]$preferUiaInvoke = $false) {
    # Scroll element into view when supported
    $scrollPat = $null
    try {
        if ($element.TryGetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern, [ref]$scrollPat)) {
            $scrollPat.ScrollIntoView()
            Start-Sleep -Milliseconds 35
        }
    } catch {}

    if ($preferUiaInvoke -and $button -eq "left" -and $clickCount -eq 1) {
        $pat = $null
        if ($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pat)) {
            $pat.Invoke()
            return [ordered]@{ clicked = $true; via = "uia-invoke" }
        }
        if ($element.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$pat)) {
            $pat.Toggle()
            return [ordered]@{ clicked = $true; via = "uia-toggle" }
        }
        if ($element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pat)) {
            $pat.Select()
            return [ordered]@{ clicked = $true; via = "uia-select" }
        }
        if ($element.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$pat)) {
            if ($pat.Current.ExpandCollapseState -eq [System.Windows.Automation.ExpandCollapseState]::Collapsed) { $pat.Expand() } else { $pat.Collapse() }
            return [ordered]@{ clicked = $true; via = "uia-expand" }
        }
    }

    $rect = $element.Current.BoundingRectangle
    $hasRect = (-not [double]::IsInfinity($rect.X)) -and (-not [double]::IsInfinity($rect.Y)) -and $rect.Width -gt 0 -and $rect.Height -gt 0
    if ($hasRect) {
        $tx = [int][Math]::Round($rect.X + ($rect.Width / 2))
        $ty = [int][Math]::Round($rect.Y + ($rect.Height / 2))
        try {
            $pt = New-Object System.Windows.Point
            if ($element.TryGetClickablePoint([ref]$pt) -and $pt.X -ge $rect.X -and $pt.X -le ($rect.X + $rect.Width) -and $pt.Y -ge $rect.Y -and $pt.Y -le ($rect.Y + $rect.Height)) {
                $tx = [int][Math]::Round($pt.X)
                $ty = [int][Math]::Round($pt.Y)
            }
        } catch {}
        [SutradharWin32]::SendMouseClick($tx, $ty, $button, $clickCount, $speed)
        return [ordered]@{ clicked = $true; via = "uia-point-click"; x = $tx; y = $ty; button = $button; clickCount = $clickCount }
    }

    # Final fallback: UIA InvokePattern if bounds were zero
    $invPat = $null
    if ($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invPat)) {
        $invPat.Invoke()
        return [ordered]@{ clicked = $true; via = "uia-invoke" }
    }
    throw "The desktop target has no clickable bounds"
}

function Resolve-KeyCode([string]$rawKey) {
    $k = $rawKey.Trim()
    $codes = @{
        "enter" = 0x0D; "return" = 0x0D; "tab" = 0x09; "escape" = 0x1B; "esc" = 0x1B
        "backspace" = 0x08; "delete" = 0x2E; "del" = 0x2E; "insert" = 0x2D; "ins" = 0x2D
        "arrowup" = 0x26; "up" = 0x26; "arrowdown" = 0x28; "down" = 0x28
        "arrowleft" = 0x25; "left" = 0x25; "arrowright" = 0x27; "right" = 0x27
        "home" = 0x24; "end" = 0x23; "pageup" = 0x21; "pgup" = 0x21; "pagedown" = 0x22; "pgdn" = 0x22
        "space" = 0x20; "spacebar" = 0x20; "capslock" = 0x14; "printscreen" = 0x2C; "prtsc" = 0x2C
        "control" = 0x11; "ctrl" = 0x11; "alt" = 0x12; "shift" = 0x10; "meta" = 0x5B; "win" = 0x5B; "super" = 0x5B; "cmd" = 0x5B
        "f1" = 0x70; "f2" = 0x71; "f3" = 0x72; "f4" = 0x73; "f5" = 0x74; "f6" = 0x75
        "f7" = 0x76; "f8" = 0x77; "f9" = 0x78; "f10" = 0x79; "f11" = 0x7A; "f12" = 0x7B
        "volumemute" = 0xAD; "volumedown" = 0xAE; "volumeup" = 0xAF
        "medianext" = 0xB0; "mediaprev" = 0xB1; "mediastop" = 0xB2; "mediaplaypause" = 0xB3
        "-" = 0xBD; "=" = 0xBB; "[" = 0xDB; "]" = 0xDD; ";" = 0xBA; "'" = 0xDE; "," = 0xBC; "." = 0xBE; "/" = 0xBF; "\" = 0xDC; '`' = 0xC0
    }
    $lower = $k.ToLowerInvariant()
    if ($codes.ContainsKey($lower)) { return [int]$codes[$lower] }
    if ($k -match "^[a-zA-Z0-9]$") { return [int][char]$k.ToUpperInvariant() }
    throw "Unsupported key: $rawKey"
}

function Send-Key($key, $modifiers) {
    $modList = New-Object System.Collections.Generic.List[string]
    foreach ($m in @($modifiers)) {
        if (-not [string]::IsNullOrWhiteSpace([string]$m)) { $modList.Add([string]$m) }
    }
    $finalKey = [string]$key
    if ($finalKey.Contains("+") -and $finalKey.Length -gt 1) {
        $parts = $finalKey.Split("+")
        for ($i = 0; $i -lt $parts.Length - 1; $i++) { $modList.Add($parts[$i].Trim()) }
        $finalKey = $parts[$parts.Length - 1].Trim()
    }
    $pressed = New-Object System.Collections.Generic.List[int]
    foreach ($modifier in $modList) {
        $code = Resolve-KeyCode $modifier
        [SutradharWin32]::SendVirtualKey([uint16]$code, $false)
        $pressed.Add($code)
    }
    $mainCode = Resolve-KeyCode $finalKey
    [SutradharWin32]::SendVirtualKey([uint16]$mainCode, $false)
    Start-Sleep -Milliseconds 18
    [SutradharWin32]::SendVirtualKey([uint16]$mainCode, $true)
    for ($index = $pressed.Count - 1; $index -ge 0; $index--) {
        [SutradharWin32]::SendVirtualKey([uint16]$pressed[$index], $true)
    }
}

$script:ProtectedTopMostHwnd = 0L

function Process-Request($request) {
    switch ([string]$request.command) {
        "health" {
            return [ordered]@{
                backend = "windows-uia-ocr"
                version = 3
                ocrAvailable = $script:WinRtOcrAvailable
                actions = @(
                    "screen_info", "screenshot", "screenshot_jpeg", "som_capture", "ocr", "windows", "window_manage",
                    "arrange_windows", "dual_observe", "extract_text", "launch_app", "observe",
                    "focus", "move", "click", "type", "key", "scroll", "drag", "draw_strokes", "hud_show", "hud_hide", "wait"
                )
            }
        }
        "screen_info" { return Get-ScreenInfo }
        "screenshot" {
            $cap = Resolve-CaptureRect $request
            $maxW = if ($null -ne $request.maxWidth) { [int]$request.maxWidth } else { 1440 }
            $showGrid = if ($null -ne $request.showGrid) { [bool]$request.showGrid } else { $true }
            $showCursor = if ($null -ne $request.showCursor) { [bool]$request.showCursor } else { $true }
            $sha = ""
            $imgW = 0; $imgH = 0; $curX = 0; $curY = 0
            $data = [SutradharWin32]::CaptureRegionAnnotated($cap.x, $cap.y, $cap.width, $cap.height, $maxW, $showGrid, $showCursor, "png", 90, [ref]$imgW, [ref]$imgH, [ref]$curX, [ref]$curY, [ref]$sha)
            return [ordered]@{
                data = $data; mime = "image/png"; hash = $sha
                x = $cap.x; y = $cap.y; width = $cap.width; height = $cap.height
                imageWidth = $imgW; imageHeight = $imgH
                cursorX = $curX; cursorY = $curY
                showGrid = $showGrid
            }
        }
        "screenshot_jpeg" {
            $cap = Resolve-CaptureRect $request
            $maxW = if ($null -ne $request.maxWidth) { [int]$request.maxWidth } else { 960 }
            $qual = if ($null -ne $request.quality) { [int]$request.quality } else { 68 }
            $sha = ""
            $imgW = 0; $imgH = 0; $curX = 0; $curY = 0
            $data = [SutradharWin32]::CaptureRegionAnnotated($cap.x, $cap.y, $cap.width, $cap.height, $maxW, $false, $true, "jpeg", $qual, [ref]$imgW, [ref]$imgH, [ref]$curX, [ref]$curY, [ref]$sha)
            return [ordered]@{
                data = $data; mime = "image/jpeg"; hash = $sha
                x = $cap.x; y = $cap.y; width = $cap.width; height = $cap.height
                imageWidth = $imgW; imageHeight = $imgH
                cursorX = $curX; cursorY = $curY
            }
        }
        "ocr" {
            $cap = Resolve-CaptureRect $request
            $res = Invoke-WinRtOcr $cap.x $cap.y $cap.width $cap.height
            return [ordered]@{ x = $cap.x; y = $cap.y; width = $cap.width; height = $cap.height; text = $res.text; lineCount = $res.lineCount; lines = $res.lines }
        }
        "som_capture" { return Capture-SetOfMark $request }
        "arrange_windows" { return Arrange-Windows $request }
        "dual_observe" {
            if ([bool]$request.arrange) {
                [void](Arrange-Windows @{ windows = @($request.windowA, $request.windowB); layout = $(if ($request.layout) { $request.layout } else { "side_by_side" }); screenIndex = $request.screenIndex })
                Start-Sleep -Milliseconds 180
            }
            $hA = Resolve-Window $request.windowA
            $hB = Resolve-Window $request.windowB
            $obsA = Observe-Window $hA $false
            $obsB = Observe-Window $hB $false
            $composite = $null
            if ([bool]$request.includeScreenshot -and $null -ne $obsA.window.bounds -and $null -ne $obsB.window.bounds) {
                $sha = ""
                $bA = $obsA.window.bounds; $bB = $obsB.window.bounds
                $png = [SutradharWin32]::StitchDualWindowsPng($bA.x, $bA.y, $bA.width, $bA.height, $obsA.window.title, $bB.x, $bB.y, $bB.width, $bB.height, $obsB.window.title, 1600, [ref]$sha)
                $composite = [ordered]@{ data = $png; mime = "image/png"; hash = $sha }
            }
            return [ordered]@{ windowA = $obsA; windowB = $obsB; compositeScreenshot = $composite }
        }
        "extract_text" {
            $handle = Resolve-Window $request.window
            $txt = Extract-WindowText $handle $request.path
            return [ordered]@{ text = $txt; length = $txt.Length; title = [SutradharWin32]::WindowText($handle) }
        }
        "hud_show" {
            [SutradharHud]::Show([string]$request.text, $(if ($null -ne $request.durationMs) { [int]$request.durationMs } else { 3200 }))
            return @{ shown = $true }
        }
        "hud_hide" {
            [SutradharHud]::Hide()
            return @{ hidden = $true }
        }
        "promote_topmost" {
            $rawHwnd = [string]$request.hwnd
            if ([string]::IsNullOrWhiteSpace($rawHwnd) -or $rawHwnd -eq "0") {
                $script:ProtectedTopMostHwnd = 0L
                return @{ promoted = $false; cleared = $true }
            }
            $val = [Int64]::Parse($rawHwnd)
            $script:ProtectedTopMostHwnd = $val
            $ok = [SutradharWin32]::PromoteTopMost($val)
            return @{ promoted = $ok; hwnd = $rawHwnd }
        }
        "windows" { return [ordered]@{ windows = @(Get-Windows) } }
        "window_manage" {
            $handle = Resolve-Window $request.window
            $act = ([string]$request.action).ToLowerInvariant()
            switch ($act) {
                "focus" { [void][SutradharWin32]::ForceForegroundWindow($handle) }
                "restore" {
                    [SutradharWin32]::ShowWindow($handle, [SutradharWin32]::SW_RESTORE) | Out-Null
                    [void][SutradharWin32]::ForceForegroundWindow($handle)
                }
                "minimize" { [SutradharWin32]::ShowWindow($handle, [SutradharWin32]::SW_MINIMIZE) | Out-Null }
                "maximize" {
                    [SutradharWin32]::ShowWindow($handle, [SutradharWin32]::SW_MAXIMIZE) | Out-Null
                    [void][SutradharWin32]::ForceForegroundWindow($handle)
                }
                "close" { [SutradharWin32]::PostMessage($handle, [SutradharWin32]::WM_CLOSE, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null }
                "move_resize" {
                    $cur = Get-WindowBounds $handle
                    $nx = if ($null -ne $request.x) { [int]$request.x } else { $cur.x }
                    $ny = if ($null -ne $request.y) { [int]$request.y } else { $cur.y }
                    $nw = if ($null -ne $request.width) { [int]$request.width } else { $cur.width }
                    $nh = if ($null -ne $request.height) { [int]$request.height } else { $cur.height }
                    [SutradharWin32]::MoveWindowFlush($handle, $nx, $ny, $nw, $nh)
                }
                default { throw "Unsupported window_manage action: $act" }
            }
            if ($script:ProtectedTopMostHwnd -gt 0) { [void][SutradharWin32]::PromoteTopMost($script:ProtectedTopMostHwnd) }
            return [ordered]@{
                id = Get-WindowId $handle
                title = [SutradharWin32]::WindowText($handle)
                action = $act
                focused = ($handle -eq [SutradharWin32]::GetForegroundWindow())
                bounds = Get-WindowBounds $handle
            }
        }
        "launch_app" {
            $target = [string]$request.target
            if ([string]::IsNullOrWhiteSpace($target)) { throw "target is required" }
            $psi = New-Object System.Diagnostics.ProcessStartInfo
            $psi.FileName = $target
            $psi.UseShellExecute = $true
            if (-not [string]::IsNullOrWhiteSpace([string]$request.args)) { $psi.Arguments = [string]$request.args }
            if (-not [string]::IsNullOrWhiteSpace([string]$request.workingDir)) { $psi.WorkingDirectory = [string]$request.workingDir }
            $proc = [System.Diagnostics.Process]::Start($psi)
            $pidVal = if ($null -ne $proc) { [int]$proc.Id } else { 0 }
            Start-Sleep -Milliseconds 350
            if ($script:ProtectedTopMostHwnd -gt 0) { [void][SutradharWin32]::PromoteTopMost($script:ProtectedTopMostHwnd) }
            return [ordered]@{ launched = $true; target = $target; processId = $pidVal }
        }
        "observe" {
            $handle = Resolve-Window $request.window
            return Observe-Window $handle ([bool]$request.includeScreenshot) ([bool]$request.includeOcr)
        }
        "focus" {
            $handle = Resolve-Window $request.window
            $okFg = [SutradharWin32]::ForceForegroundWindow($handle)
            if ($script:ProtectedTopMostHwnd -gt 0) { [void][SutradharWin32]::PromoteTopMost($script:ProtectedTopMostHwnd) }
            return [ordered]@{ focused = Get-WindowId $handle; title = [SutradharWin32]::WindowText($handle); foregroundConfirmed = $okFg }
        }
        "move" {
            $tx = [int]$request.x; $ty = [int]$request.y
            $spd = if ($request.speed) { [string]$request.speed } else { "human" }
            [SutradharWin32]::SmoothMoveCursorWithSpeed($tx, $ty, 10, $spd)
            return [ordered]@{ moved = $true; x = $tx; y = $ty; speed = $spd }
        }
        "click" {
            $btn = if ($request.button) { [string]$request.button } else { "left" }
            $count = [Math]::Max(1, [Math]::Min(3, $(if ($null -ne $request.clickCount) { [int]$request.clickCount } else { 1 })))
            $spd = if ($request.speed) { [string]$request.speed } else { "human" }
            if (-not [string]::IsNullOrWhiteSpace([string]$request.window) -and [string]$request.window -ne "focused-window") {
                try {
                    $hWin = Resolve-Window $request.window
                    [void][SutradharWin32]::ForceForegroundWindow($hWin)
                    Start-Sleep -Milliseconds 35
                } catch {}
            }
            if ($null -ne $request.path -and @($request.path).Count -gt 0) {
                try {
                    $handle = Resolve-Window $request.window
                    [void][SutradharWin32]::ForceForegroundWindow($handle)
                    Start-Sleep -Milliseconds 25
                    $el = Resolve-Element $handle $request.path
                    return Invoke-Element $el $btn $count $spd ([bool]$request.preferUiaInvoke)
                } catch {
                    # Fall through to coordinate click if UIA path became stale
                    if ($null -eq $request.x -or $null -eq $request.y) { throw }
                }
            }
            $tx = [int]$request.x; $ty = [int]$request.y
            [SutradharWin32]::SendMouseClick($tx, $ty, $btn, $count, $spd)
            return [ordered]@{ clicked = $true; via = "sendinput-click"; x = $tx; y = $ty; button = $btn; clickCount = $count }
        }
        "type" {
            $spd = if ($request.speed) { [string]$request.speed } else { "human" }
            $targetEl = $null
            if (-not [string]::IsNullOrWhiteSpace([string]$request.window) -and [string]$request.window -ne "focused-window") {
                try {
                    $hWin = Resolve-Window $request.window
                    [void][SutradharWin32]::ForceForegroundWindow($hWin)
                    Start-Sleep -Milliseconds 35
                } catch {}
            }
            if ($null -ne $request.path -and @($request.path).Count -gt 0) {
                try {
                    $handle = Resolve-Window $request.window
                    [void][SutradharWin32]::ForceForegroundWindow($handle)
                    $targetEl = Resolve-Element $handle $request.path
                    try { $targetEl.SetFocus() } catch {}
                    $rect = $targetEl.Current.BoundingRectangle
                    if ((-not [double]::IsInfinity($rect.X)) -and $rect.Width -gt 0 -and $rect.Height -gt 0) {
                        $cx = [int][Math]::Round($rect.X + ($rect.Width / 2))
                        $cy = [int][Math]::Round($rect.Y + ($rect.Height / 2))
                        [SutradharWin32]::SendMouseClick($cx, $cy, "left", 1, $spd)
                        Start-Sleep -Milliseconds 45
                    }
                } catch { $targetEl = $null }
            } elseif ($null -ne $request.x -and $null -ne $request.y) {
                [SutradharWin32]::SendMouseClick([int]$request.x, [int]$request.y, "left", 1, $spd)
                Start-Sleep -Milliseconds 45
            }
            if ([bool]$request.clear) {
                if ($null -ne $targetEl) {
                    $vp = $null
                    try {
                        if ($targetEl.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp) -and (-not $vp.Current.IsReadOnly)) {
                            $vp.SetValue("")
                        }
                    } catch {}
                }
                Send-Key "a" @("Control")
                Start-Sleep -Milliseconds 30
                Send-Key "Backspace" @()
                Start-Sleep -Milliseconds 30
            }
            $txt = [string]$request.text
            if (-not [string]::IsNullOrEmpty($txt)) {
                [SutradharWin32]::SendUnicodeText($txt)
                Start-Sleep -Milliseconds 30
                # Verify via ValuePattern if available; fallback to ValuePattern.SetValue if SendInput was ignored
                if ($null -ne $targetEl) {
                    $vp2 = $null
                    try {
                        if ($targetEl.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp2) -and (-not $vp2.Current.IsReadOnly)) {
                            $curVal = [string]$vp2.Current.Value
                            if ([string]::IsNullOrEmpty($curVal) -and $txt.Length -gt 0) {
                                $vp2.SetValue($txt)
                            }
                        }
                    } catch {}
                }
            }
            if ([bool]$request.submit) {
                Start-Sleep -Milliseconds 35
                Send-Key "Enter" @()
            }
            $verifiedValue = $null
            if ($null -ne $targetEl) {
                $vpRead = $null
                try {
                    if ($targetEl.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vpRead)) {
                        $verifiedValue = ([string]$vpRead.Current.Value)
                        if ($verifiedValue.Length -gt 120) { $verifiedValue = $verifiedValue.Substring(0, 120) }
                    }
                } catch {}
            }
            return [ordered]@{ typed = $true; length = $txt.Length; verifiedValue = $verifiedValue }
        }
        "key" { Send-Key ([string]$request.key) $request.modifiers; return @{ pressed = $true; key = [string]$request.key } }
        "scroll" {
            if ($null -ne $request.x -and $null -ne $request.y) {
                [SutradharWin32]::SmoothMoveCursor([int]$request.x, [int]$request.y, 6)
            }
            $dx = if ($null -ne $request.deltaX) { [int]$request.deltaX } else { 0 }
            $dy = if ($null -ne $request.deltaY) { [int]$request.deltaY } else { 0 }
            [SutradharWin32]::SendMouseWheel($dx, $dy)
            return @{ scrolled = $true; deltaX = $dx; deltaY = $dy }
        }
        "drag" {
            $path = @($request.path)
            if ($path.Count -lt 2) { throw "Drag path must contain at least two points" }
            $btn = if ($request.button) { [string]$request.button } else { "left" }
            $stepPx = if ($null -ne $request.stepPx) { [int]$request.stepPx } else { 4 }
            $stepDelayMs = if ($null -ne $request.stepDelayMs) { [int]$request.stepDelayMs } else { 4 }
            $xs = New-Object int[] $path.Count
            $ys = New-Object int[] $path.Count
            for ($p = 0; $p -lt $path.Count; $p++) {
                $xs[$p] = [int][Math]::Round([double]$path[$p].x)
                $ys[$p] = [int][Math]::Round([double]$path[$p].y)
            }
            [SutradharWin32]::DrawLinearStroke($xs, $ys, $btn, $stepPx, $stepDelayMs)
            return [ordered]@{ dragged = $true; points = $path.Count; button = $btn }
        }
        "draw_strokes" {
            if (-not [string]::IsNullOrWhiteSpace([string]$request.window) -and [string]$request.window -ne "focused-window") {
                try {
                    $hWin = Resolve-Window $request.window
                    [void][SutradharWin32]::ForceForegroundWindow($hWin)
                    Start-Sleep -Milliseconds 45
                } catch {}
            }
            $strokes = @($request.strokes)
            if ($strokes.Count -eq 0) { throw "strokes array must contain at least one stroke" }
            $totalPts = 0
            $drawn = 0
            foreach ($stroke in $strokes) {
                $pts = @($stroke.points)
                if ($pts.Count -lt 2) { continue }
                $btn = if ($stroke.button) { [string]$stroke.button } else { "left" }
                $stepPx = if ($null -ne $stroke.stepPx) { [int]$stroke.stepPx } else { 4 }
                $stepDelayMs = if ($null -ne $stroke.stepDelayMs) { [int]$stroke.stepDelayMs } else { 3 }
                $xs = New-Object int[] $pts.Count
                $ys = New-Object int[] $pts.Count
                for ($p = 0; $p -lt $pts.Count; $p++) {
                    $xs[$p] = [int][Math]::Round([double]$pts[$p].x)
                    $ys[$p] = [int][Math]::Round([double]$pts[$p].y)
                }
                [SutradharWin32]::DrawLinearStroke($xs, $ys, $btn, $stepPx, $stepDelayMs)
                $totalPts += $pts.Count
                $drawn++
                Start-Sleep -Milliseconds 22
            }
            return [ordered]@{ drawn = $true; strokeCount = $drawn; totalPoints = $totalPts }
        }
        default { throw "Unsupported helper command: $($request.command)" }
    }
}

while ($true) {
    $line = [Console]::ReadLine()
    if ($null -eq $line) { break }
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try {
        $request = $line | ConvertFrom-Json
        $result = Process-Request $request
        [Console]::WriteLine((([ordered]@{ id = [string]$request.id; ok = $true; data = $result }) | ConvertTo-Json -Compress -Depth 20))
    } catch {
        [Console]::WriteLine((([ordered]@{ id = [string]$request.id; ok = $false; error = $_.Exception.Message }) | ConvertTo-Json -Compress -Depth 20))
    }
    [Console]::Out.Flush()
}
