// Probe: which code in `next build` reads the upload directory?
// Hook fs/opendir+readdir and print a stack trace on first touch.
const fs = require("fs");
let printed = false;
function report(what, stack) {
  if (printed) return;
  printed = true;
  console.log("=== TOUCHED:", what);
  console.log(stack.split("\n").slice(0, 30).join("\n"));
  console.log("=== END");
}
const origOpenSync = fs.openSync;
fs.openSync = function (p, ...rest) {
  if (typeof p === "string" && p.includes("/upload")) {
    report(p, new Error().stack);
  }
  return origOpenSync.call(this, p, ...rest);
};
const origReaddirSync = fs.readdirSync;
fs.readdirSync = function (p, ...rest) {
  if (typeof p === "string" && p.includes("/upload")) {
    report("readdirSync " + p, new Error().stack);
  }
  return origReaddirSync.call(this, p, ...rest);
};
const origOpendir = fs.opendir;
fs.opendir = function (p, ...rest) {
  if (typeof p === "string" && p.includes("/upload")) {
    report("fs.opendir " + p, new Error().stack);
  }
  return origOpendir.call(this, p, ...rest);
};
const origOpendirSync = fs.opendirSync;
fs.opendirSync = function (p, ...rest) {
  if (typeof p === "string" && p.includes("/upload")) {
    report("fs.opendirSync " + p, new Error().stack);
  }
  return origOpendirSync.call(this, p, ...rest);
};
