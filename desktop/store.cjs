const fs = require("node:fs");
const path = require("node:path");

module.exports = function studyStore(directory) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    return (key, data) => {
        if (typeof key !== "string" || !/^hangzoo:(bank|bank-meta|problems|sets|prefs|folders):v1$/.test(key))
            return false;
        const file = path.join(directory, key.split(":")[1] + ".json");
        if (data === undefined) return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
        if (typeof data !== "string") return false;
        JSON.parse(data);
        fs.writeFileSync(file + ".tmp", data, { mode: 0o600, flush: true });
        fs.renameSync(file + ".tmp", file);
        return true;
    };
};
