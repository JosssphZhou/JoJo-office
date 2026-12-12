// What the office's fullscreen needs and Electron doesn't offer: the menu bar and the Dock hidden outright. Electron's
// simple fullscreen only sets them to hide automatically, so the menu bar still slides down whenever the mouse
// reaches the top of the screen; its kiosk mode hides them but also turns off ⌘Tab. build.mjs compiles this into
// presentation.node, a Node-API module, so it loads in any Electron (see fullscreen.mjs).
#define NAPI_VERSION 8
#import <AppKit/AppKit.h>
#include <node_api.h>

// set(options): [NSApp setPresentationOptions:], which throws for a combination AppKit refuses.
static napi_value Set(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  uint32_t options = 0;
  if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok || argc < 1
      || napi_get_value_uint32(env, argv[0], &options) != napi_ok) {
    napi_throw_type_error(env, NULL, "set() takes the presentation options as a number");
    return NULL;
  }
  @try {
    [NSApp setPresentationOptions:(NSApplicationPresentationOptions)options];
  } @catch (NSException *error) {
    napi_throw_error(env, NULL, error.reason.UTF8String);
  }
  return NULL;
}

// get(): the options the office asked for, whether or not it's the app in front.
static napi_value Get(napi_env env, napi_callback_info info) {
  napi_value result;
  napi_create_uint32(env, (uint32_t)NSApp.presentationOptions, &result);
  return result;
}

NAPI_MODULE_INIT() {
  napi_value set, get;
  napi_create_function(env, "set", NAPI_AUTO_LENGTH, Set, NULL, &set);
  napi_create_function(env, "get", NAPI_AUTO_LENGTH, Get, NULL, &get);
  napi_set_named_property(env, exports, "set", set);
  napi_set_named_property(env, exports, "get", get);
  return exports;
}
