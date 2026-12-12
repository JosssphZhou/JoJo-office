-- Stands in, for the browser build of Balatro (scripts/balatro-web/), for what the Mac build's runtime has and
-- love.js lacks: LuaJIT's jit and bit, the Playstack platform module, a math.randomseed that keeps fractions, and
-- threads for the game to save in. It is loaded before the game's own code.
if not jit then jit = { arch = 'wasm', os = 'Web', off = function() end, on = function() end, status = function() return false end } end

if not package.preload['bit'] then
  local floor = math.floor
  local function tobit(x)
    x = x % 4294967296
    if x >= 2147483648 then x = x - 4294967296 end
    return x
  end
  local function u(x) return x % 4294967296 end
  local function op(f)
    return function(a, b)
      a, b = u(a), u(b)
      local r, p = 0, 1
      for _ = 1, 32 do
        local x, y = a % 2, b % 2
        if f(x, y) == 1 then r = r + p end
        a, b, p = floor(a / 2), floor(b / 2), p * 2
      end
      return tobit(r)
    end
  end
  local band = op(function(x, y) return (x == 1 and y == 1) and 1 or 0 end)
  local bor = op(function(x, y) return (x == 1 or y == 1) and 1 or 0 end)
  local bxor = op(function(x, y) return (x ~= y) and 1 or 0 end)
  local bit = {
    tobit = tobit, band = band, bor = bor, bxor = bxor,
    bnot = function(a) return tobit(-1 - u(a)) end,
    lshift = function(a, n) return tobit(u(a) * 2 ^ (n % 32)) end,
    rshift = function(a, n) return tobit(floor(u(a) / 2 ^ (n % 32))) end,
    arshift = function(a, n) return tobit(floor(tobit(a) / 2 ^ (n % 32))) end,
  }
  package.preload['bit'] = function() return bit end
  package.loaded['bit'] = bit
end

-- love.platform: no cloud, no achievements; saves and loads go straight to the local files.
local function noop() end
local platform = { _loads = {}, _saves = {} }
platform.earlyInit = noop
platform.isArcade = function() return false end
platform.isPremium = function() return true end
platform.isOffline = function() return false end
platform.isFirstTimePlaying = function() return false end
platform.anyButtonPressed = function() return false end
platform.hideSplashScreen = noop
platform.requestTrackingPermission = noop
platform.requestReview = noop
platform.authenticateLocalPlayer = noop
platform.setProfileButtonActive = noop
platform.unlockAchievement = noop
platform.getNotchPosition = function() return 'none' end
platform.event = noop
platform.resolveConflict = noop
platform.setLoadGameCallback = function(cb) platform._loadcb = cb end
platform.setSaveGameCallback = function(cb) platform._savecb = cb end
platform.loadGameFile = function(file) table.insert(platform._loads, file) end
platform.runLoadGameCallbacks = function()
  local list = platform._loads
  platform._loads = {}
  for _, f in ipairs(list) do
    local c = love.filesystem.getInfo(f) and love.filesystem.read(f) or nil
    platform._loadcb(f, c and 0 or 6, '', c, nil)
  end
end
platform.saveGameFile = function(file, contents)
  love.filesystem.write(file, contents)
  table.insert(platform._saves, file)
end
platform.runSaveGameCallbacks = function()
  local list = platform._saves
  platform._saves = {}
  for _, f in ipairs(list) do platform._savecb(f, 0, '', nil, nil) end
end
platform.localGetInfo = function(...) return love.filesystem.getInfo(...) end
platform.localRead = function(...) return love.filesystem.read(...) end
platform.localWrite = function(...) return love.filesystem.write(...) end
platform.localRemove = function(...) return love.filesystem.remove(...) end
package.preload['love.platform'] = function() return platform end
love.platform = platform

-- Plain Lua 5.1 truncates the seed to a whole number, so every seed in [0, 1) became 0 and the game's
-- "pick again until it is available" loops never ended. LuaJIT takes the whole double.
do
  local seed = math.randomseed
  math.randomseed = function(x)
    if type(x) == 'string' then
      local h = 0
      for i = 1, #x do h = (h * 31 + x:byte(i)) % 2147483647 end
      return seed(h)
    end
    return seed(math.floor((x * 1000003) % 2147483647))
  end
end

-- love.js's compatibility build can't start a thread, so the game's save thread never ran and nothing was ever
-- saved. Here the save thread runs on the game's own thread instead: build.sh turns its endless loop into a single
-- pass (SAVE_PASS), and the shim runs one pass a frame, ahead of the frame's update.
if love.thread and love.timer and love.filesystem then
  local newThread, passes = love.thread.newThread, {}
  love.thread.newThread = function(file, ...)
    if file ~= 'engine/save_manager.lua' then return newThread(file, ...) end
    local started = false
    local thread = {}
    function thread:start()
      if started then return true end
      started = true
      -- Its globals (the channels, the callback) in a table of its own, as they would be in a thread.
      local env = setmetatable({}, { __index = _G })
      local chunk = assert(love.filesystem.load(file))
      setfenv(chunk, env)
      chunk()
      if env.SAVE_PASS then table.insert(passes, env.SAVE_PASS) end
      return true
    end
    function thread:isRunning() return started end
    function thread:getError() return nil end
    function thread:wait() end
    return thread
  end
  local step = love.timer.step
  love.timer.step = function(...)
    for _, pass in ipairs(passes) do
      local ok, err = pcall(pass)
      if not ok then print('[shim] save: ' .. tostring(err)) end
    end
    return step(...)
  end
end
