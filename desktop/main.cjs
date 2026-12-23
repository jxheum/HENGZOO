const { app, BrowserWindow, dialog, ipcMain, shell, session, systemPreferences } = require("electron");
const { fork } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const os = require("node:os");
const studyStore = require("./store.cjs");

// Reuse the original profile, including cookies, PDF indexes and study history.
if (!app.commandLine.hasSwitch("user-data-dir")) {
    app.setPath("userData", path.join(app.getPath("appData"), "행ZOO"));
}

let child,
    main,
    quitting = false;
if (!app.requestSingleInstanceLock()) app.quit();
else {
    app.on("second-instance", () => {
        main?.restore();
        main?.focus();
    });
    app.whenReady().then(start).catch(fail);
    app.on("before-quit", () => {
        quitting = true;
        child?.kill();
    });
    app.on("window-all-closed", () => app.quit());
}

function fail(error) {
    if (quitting) return;
    dialog.showErrorBox("문제은행.ZOO 실행 오류", error.message);
    app.quit();
}

async function start() {
    const secret = randomUUID();
    const root = app.getAppPath();
    const data = app.getPath("userData");
    const store = studyStore(path.join(data, "study"));
    child = fork(path.join(root, "desktop/server.cjs"), [], {
        cwd: root,
        env: {
            ...process.env,
            ELECTRON_RUN_AS_NODE: "1",
            NODE_ENV: "production",
            NEXT_TELEMETRY_DISABLED: "1",
            HENGZOO_DATA: data,
        },
    });
    child.on("exit", () =>
        fail(new Error("로컬 서비스를 시작하거나 유지할 수 없습니다. 앱을 다시 실행해 주세요.")),
    );
    const origin = await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("message", ({ port }) => resolve("http://127.0.0.1:" + port));
        child.send({ secret });
    });
    const mac = process.platform === "darwin";
    const glass =
        mac &&
        Number(os.release().split(".")[0]) >= 25 &&
        !systemPreferences.getUserDefault("reduceTransparency", "boolean");
    const windows = process.platform === "win32";
    const ses = session.defaultSession;
    ses.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
    ses.webRequest.onBeforeSendHeaders((details, done) => {
        const requestHeaders = details.requestHeaders;
        if (details.url.startsWith(origin + "/")) requestHeaders["X-Hengzoo-Session"] = secret;
        done({ requestHeaders });
    });
    const icon = path.join(root, "HENGZOO_icon.png");
    if (mac && !app.isPackaged) app.dock.setIcon(icon);
    const bundleIcon = mac && app.isPackaged
        ? app.getFileIcon(path.resolve(process.execPath, "../../.."), { size: "large" })
            .then(image => image.isEmpty() ? null : image.toDataURL()).catch(() => null)
        : null;
    ipcMain.handle("app-icon", () => bundleIcon);
    main = new BrowserWindow({
        ...(!mac && { icon }),
        title: "문제은행.ZOO",
        width: 1320,
        height: 890,
        minWidth: 940,
        minHeight: 660,
        show: false,
        autoHideMenuBar: true,
        backgroundColor: mac || windows ? "#00000000" : "#edf2fa",
        ...(mac
            ? { titleBarStyle: "hiddenInset", transparent: true, ...(!glass && { vibrancy: "sidebar" }) }
            : {}),
        ...(windows && Number(os.release().split(".")[2]) >= 22621 ? { backgroundMaterial: "mica" } : {}),
        webPreferences: {
            preload: path.join(__dirname, "preload.cjs"),
            nodeIntegration: false,
            sandbox: true,
            contextIsolation: true,
        },
    });
    ipcMain.on("native-theme", (event, mode) => {
        if (event.senderFrame === main.webContents.mainFrame && event.senderFrame.url.startsWith(origin + "/")
            && ["light", "dark", "system"].includes(mode)) require("electron").nativeTheme.themeSource = mode;
    });
    ipcMain.on("study-data", (event, key, value) => {
        if (event.senderFrame !== main.webContents.mainFrame || !event.senderFrame.url.startsWith(origin + "/")) {
            event.returnValue = false;
            return;
        }
        try {
            event.returnValue = store(key, value);
        } catch {
            event.returnValue = false;
            dialog.showErrorBox("저장 오류", "로컬 기록 파일과 저장 공간을 확인해 주세요.");
        }
    });
    main.webContents.on("will-navigate", (event, url) => {
        if (!url.startsWith(origin + "/")) event.preventDefault();
    });
    main.webContents.setWindowOpenHandler(({ url }) => {
        if (url === "https://chatgpt.com/settings/usage") void shell.openExternal(url);
        return { action: "deny" };
    });
    await main.loadURL(origin + "/");
    if (mac) main.setWindowButtonVisibility(true);
    if (glass) {
        try {
            const module = require("electron-liquid-glass");
            const id = (module.default ?? module).addView(main.getNativeWindowHandle(), { cornerRadius: 18 });
            if (id < 0) main.setVibrancy("sidebar");
        } catch {
            main.setVibrancy("sidebar");
        }
    }
    main.show();
}
