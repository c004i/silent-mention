// @description Adds a chat-bar @ button that sends messages without mention or reply pings.
// @version 1.1.0
// @author c004i
// @permissions discord-write

const STORAGE_KEY = "silentMentions";
const ACTIVE_TINT = 0xFFED4245; // Discord red, as 32-bit ARGB.

// Normal at-sign icon.
const ICON_OFF =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>';

// At-sign with a slash, shown while silent mentions are enabled.
const ICON_ON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/><path d="M3 3l18 18"/></svg>';

let enabled = false;

function loadState() {
  try {
    enabled = phoenix.storage.get(STORAGE_KEY) === true;
  } catch (error) {
    phoenix.log.warn("Silent mentions: could not read saved state", String(error));
  }
}

function saveState() {
  try {
    phoenix.storage.set(STORAGE_KEY, enabled);
  } catch (error) {
    phoenix.log.warn("Silent mentions: could not save state", String(error));
  }
}

function stateLabel() {
  return enabled
    ? "Silent mentions: ON - no pings"
    : "Silent mentions: OFF";
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function rewriteSend(body) {
  // Keep any other allowed_mentions fields, but force no mention parsing and no reply ping.
  const existing = isObject(body.allowed_mentions) ? body.allowed_mentions : {};
  return {
    ...body,
    allowed_mentions: {
      ...existing,
      parse: [],
      replied_user: false,
    },
  };
}

// Rewrite POST /channels/<id>/messages before Phoenix sends it.
// Multipart uploads are not JSON, so req.json() returns null and they pass through untouched.
function onSendRequest(req) {
  if (!enabled) return undefined;

  let body;
  try {
    body = req.json();
  } catch (error) {
    return undefined;
  }

  if (!isObject(body)) return undefined;
  return { body: rewriteSend(body) };
}

let button = null;
const cleanups = [];

function refreshButton() {
  if (!button || typeof button.update !== "function") return;

  try {
    button.update({
      icon: enabled ? ICON_ON : ICON_OFF,
      label: stateLabel(),
      tint: enabled ? ACTIVE_TINT : null,
    });
  } catch (error) {
    phoenix.log.warn("Silent mentions: button update failed", String(error));
  }
}

function toggle() {
  enabled = !enabled;
  saveState();
  refreshButton();
}

if (typeof phoenix.onUnload === "function") {
  phoenix.onUnload(() => {
    for (const cleanup of cleanups.splice(0)) {
      try {
        if (typeof cleanup === "function") cleanup();
      } catch (error) {
        phoenix.log.warn("Silent mentions: cleanup failed", String(error));
      }
    }
    button = null;
  });
}

// Read the saved toggle before drawing the button or arming the hook.
loadState();

// Only message sends on /channels/<id>/messages are touched; edits and bulk deletes use other methods/paths.
if (phoenix.discord && typeof phoenix.discord.onRequest === "function") {
  try {
    const removeHook = phoenix.discord.onRequest(
      {
        method: "POST",
        pathPrefix: "/channels/",
        pathSuffix: "/messages",
      },
      onSendRequest
    );
    if (typeof removeHook === "function") cleanups.push(removeHook);
  } catch (error) {
    phoenix.log.error(
      "Silent mentions: could not install request hook",
      String(error)
    );
  }
} else {
  phoenix.log.warn("Silent mentions: phoenix.discord.onRequest is not available");
}

// Add the toggle to the composer/chat bar.
if (phoenix.ui && typeof phoenix.ui.addComposerButton === "function") {
  try {
    const options = {
      icon: enabled ? ICON_ON : ICON_OFF,
      label: stateLabel(),
      onPress: toggle,
    };
    if (enabled) options.tint = ACTIVE_TINT;
    button = phoenix.ui.addComposerButton(options);
    if (typeof button === "function") cleanups.push(button);
  } catch (error) {
    button = null;
    phoenix.log.warn("Silent mentions: composer button unavailable", String(error));
  }
} else {
  phoenix.log.warn(
    "Silent mentions: addComposerButton is not available on this build"
  );
}

// Fallback command; also works when the composer button is present.
if (phoenix.commands && typeof phoenix.commands.register === "function") {
  try {
    const removeCommand = phoenix.commands.register({
      name: "silentmention",
      description: "Toggle silent mentions (no pings)",
      execute(_args, ctx) {
        toggle();
        if (ctx && typeof ctx.reply === "function") ctx.reply(stateLabel());
      },
    });
    if (typeof removeCommand === "function") cleanups.push(removeCommand);
  } catch (error) {
    phoenix.log.warn("Silent mentions: command unavailable", String(error));
  }
} else {
  phoenix.log.warn(
    "Silent mentions: phoenix.commands.register is not available on this build"
  );
}
