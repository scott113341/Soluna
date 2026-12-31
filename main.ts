import SunCalc from "suncalc3";
import { format } from "small-date";

///////////////
// CONSTANTS //
///////////////

const NOW = new Date();

const ENVIRONMENT = process.env.NODE_ENV;
const DEVELOPMENT = ENVIRONMENT === "development";
const PRODUCTION = ENVIRONMENT === "production";

const LOCAL_FILE_MANAGER = FileManager.local();
const CACHE_DIR = LOCAL_FILE_MANAGER.cacheDirectory();

const LOCATION_TIMEOUT_MS = 5000;
const LOCATION_CACHE_FILE_PATH = CACHE_DIR + `/soluna.${ENVIRONMENT}.location.json`;
const LOCATION_CACHE_VERSION = 1;

//////////
// MAIN //
//////////

(async () => {
  try {
    const widget = await buildWidget();
    Script.setWidget(widget);
    // Only show the preview when running in the app
    if (!config.runsInWidget) await widget.presentMedium();
    Script.complete();
  } catch (e) {
    console.log(e);
  }
})();

async function buildWidget() {
  /////////////////////////////////////
  // GET AND CALCULATE SUN/MOON INFO //
  /////////////////////////////////////

  // Get info for today
  const { latitude, longitude, locationStr } = await getLocationInfo();
  const sunMoonInfo = getSunMoonInfo(NOW, latitude, longitude);

  // Get info for yesterday
  const yesterday = new Date(NOW);
  yesterday.setDate(NOW.getDate() - 1);
  const yesterdaySunMoonInfo = getSunMoonInfo(yesterday, latitude, longitude);

  // Calculate deltas between today/yesterday
  const { dayDeltaMsStr, sunriseDeltaStr, sunsetDeltaStr } = getDeltas(
    sunMoonInfo,
    yesterdaySunMoonInfo,
  );

  // Get yearly daylight min/max
  const { minMs, minStr, maxMs, maxStr } = getYearlyDaylightInfo(latitude, longitude);

  // Find current "percent progress" between yearly daylight min/max
  const percentProgress = (sunMoonInfo.dayLengthMs - minMs) / (maxMs - minMs);
  const percentProgressStr = (percentProgress * 100).toPrecision(3).toString() + "%";

  //////////////////
  // BUILD WIDGET //
  //////////////////

  const widget = new ListWidget();
  const stack = widget.addStack();
  stack.layoutVertically();
  const monoFont = new Font("CourierNewPS-BoldMT", 18);

  [
    stack.addText(`Daytime: ${sunMoonInfo.dayLengthStr} (${dayDeltaMsStr})`),
    stack.addText(`Sunrise: ${sunMoonInfo.sunriseStr}   (${sunriseDeltaStr})`),
    stack.addText(`Sunset:  ${sunMoonInfo.sunsetStr}   (${sunsetDeltaStr})`),
  ].forEach((text) => (text.font = monoFont));

  stack.addSpacer(8);

  const minMaxProgressText = stack.addText(`${minStr} - ${maxStr} (${percentProgressStr})`);
  minMaxProgressText.font = Font.systemFont(14);

  const moonData = [
    sunMoonInfo.moonEmoji,
    sunMoonInfo.moonPhase,
    `↑${sunMoonInfo.moonriseStr}`,
    `↓${sunMoonInfo.moonsetStr}`,
    `(${Math.round(sunMoonInfo.moonFraction * 100)}%)`,
  ];
  const moonText = stack.addText(moonData.join(" "));
  moonText.font = Font.systemFont(14);

  stack.addSpacer(8);

  const refreshText = stack.addText(
    `Refreshed ${format(new Date(), "HH:mm MMM d")} in ${locationStr}`,
  );
  refreshText.font = Font.systemFont(12);
  if (DEVELOPMENT) {
    refreshText.textColor = new Color("#ff0000", 100);
  }

  // Refresh after midnight or in 4 hours, whichever is first. This is only the earliest
  // time that a refresh can occur; iOS decides when it actually happens.
  const nextMidnight = new Date(NOW);
  nextMidnight.setHours(24, 0, 0, 0);
  const inFourHours = new Date(NOW.getTime() + 4 * 60 * 60 * 1000);
  widget.refreshAfterDate = nextMidnight < inFourHours ? nextMidnight : inFourHours;

  return widget;
}

/////////////////
// GEOLOCATION //
/////////////////

type LocationInfo = {
  latitude: number;
  longitude: number;
  location: Location.GeocodeSummary | undefined;
  locationStr: string;
};

async function getLocationInfo(): Promise<LocationInfo> {
  // Try looking up location info normally, but race with a timeout
  let locationInfo = await Promise.race([lookupLocationInfo(), delay(LOCATION_TIMEOUT_MS)]);

  // Get location from cache if timeout was reached
  if (!locationInfo) {
    log(`Fell back to cached location after ${LOCATION_TIMEOUT_MS}ms`);
    locationInfo = getCachedLocationInfo();

    // Just try a real lookup again if cache didn't return anything
    if (!locationInfo) {
      log("Cache failed... looking up location again");
      locationInfo = await lookupLocationInfo();
    }
  }

  if (!locationInfo) throw new Error("Could not determine location");

  return locationInfo;
}

// Does an actual location lookup using the Scriptable/iOS geolocation API
async function lookupLocationInfo(): Promise<LocationInfo | null> {
  try {
    Location.setAccuracyToThreeKilometers();
    const { latitude, longitude } = await Location.current();
    const locations = await Location.reverseGeocode(latitude, longitude);
    const location = locations[0];
    const locationStr = location
      ? `${location.locality}, ${location.administrativeArea}`
      : "Unknown";

    const locationInfo = { latitude, longitude, location, locationStr };
    cacheLocationInfo(locationInfo);
    return locationInfo;
  } catch (e) {
    // The above `Location.current()` call can intermittently fail for some reason, with error:
    //   "The operation couldn’t be completed. (kCLErrorDomain error 1.)"
    // Some surface-level searching didn't turn up any promising leads as to why, but it's fine
    // because we can fall back to cached location when this happens. Seems to happen more
    // frequently when the widget tries to refresh while the phone is sleeping. Happens maybe ~10%
    // of the time.
    log(`Error looking up location: ${errorMessage(e)}`);
    return null;
  }
}

function getCachedLocationInfo(): LocationInfo | null {
  try {
    const locationInfo = JSON.parse(LOCAL_FILE_MANAGER.readString(LOCATION_CACHE_FILE_PATH));

    log({ locationInfo, LOCATION_CACHE_VERSION });

    if (locationInfo.version === LOCATION_CACHE_VERSION) {
      return locationInfo;
    } else {
      throw new Error(
        `Cached location version is ${locationInfo.version}; expected ${LOCATION_CACHE_VERSION}`,
      );
    }
  } catch (e) {
    log(`Error reading cached location: ${errorMessage(e)}`);
  }

  return null;
}

function cacheLocationInfo(locationInfo: LocationInfo) {
  LOCAL_FILE_MANAGER.writeString(
    LOCATION_CACHE_FILE_PATH,
    JSON.stringify({
      version: LOCATION_CACHE_VERSION,
      cachedAt: NOW,
      ...locationInfo,
    }),
  );
}

//////////////////
// CALCULATIONS //
//////////////////

function getSunMoonInfo(date: Date, lat: number, lng: number) {
  // Time padding
  const p = (num: number) => num.toString().padStart(2, "0");

  // SunCalc returns NaN instead of a Date when the moon doesn't rise/set on a
  // given day, which happens at high latitudes
  const moonTimeStr = (time: Date | number) =>
    time instanceof Date ? p(time.getHours()) + ":" + p(time.getMinutes()) : "--:--";

  // Sun
  const st = SunCalc.getSunTimes(date, lat, lng);
  const sunrise = st.sunriseStart.value;
  const sunset = st.sunsetEnd.value;
  const sunriseStr = p(sunrise.getHours()) + ":" + p(sunrise.getMinutes());
  const sunsetStr = p(sunset.getHours()) + ":" + p(sunset.getMinutes());

  // Day length
  const dayLengthMs = sunset.getTime() - sunrise.getTime();
  const dayLengthStr = lengthMsToHHMM(dayLengthMs);

  // Moon times
  const mt = SunCalc.getMoonTimes(date, lat, lng, false);
  const moonriseStr = moonTimeStr(mt.rise);
  const moonsetStr = moonTimeStr(mt.set);

  // Moon phase
  const mp = SunCalc.getMoonIllumination(date.valueOf());

  // Switch moon emojis to non-face ones
  let moonEmoji = mp.phase.emoji;
  if (moonEmoji === "🌚") moonEmoji = "🌑";
  if (moonEmoji === "🌝") moonEmoji = "🌕";

  // Use "half" names instead of "quarter" ones
  let moonPhase = mp.phase.name;
  if (moonPhase === "First Quarter") moonPhase = "Waxing Half";
  if (moonPhase === "third Quarter") moonPhase = "Waning Half";

  return {
    sunrise,
    sunriseStr,
    sunset,
    sunsetStr,
    dayLengthMs,
    dayLengthStr,
    moonrise: mt.rise,
    moonriseStr,
    moonset: mt.set,
    moonsetStr,
    moonFraction: mp.fraction,
    moonPhase,
    moonEmoji,
  };
}

type SunMoonInfo = ReturnType<typeof getSunMoonInfo>;

function getDeltas(sunMoonInfo: SunMoonInfo, yesterdaySunMoonInfo: SunMoonInfo) {
  const dayDeltaMs = sunMoonInfo.dayLengthMs - yesterdaySunMoonInfo.dayLengthMs;
  const dayDeltaMsStr = lengthMsToDeltaStr(dayDeltaMs);

  function delta(today: Date, yesterday: Date) {
    const todayMidnight = new Date(today);
    todayMidnight.setHours(0, 0, 0, 0);
    const todayMsSinceMidnight = today.getTime() - todayMidnight.getTime();

    const yesterdayMidnight = new Date(yesterday);
    yesterdayMidnight.setHours(0, 0, 0, 0);
    const yesterdayMsSinceMidnight = yesterday.getTime() - yesterdayMidnight.getTime();

    return todayMsSinceMidnight - yesterdayMsSinceMidnight;
  }

  const sunriseDeltaMs = delta(sunMoonInfo.sunrise, yesterdaySunMoonInfo.sunrise);
  const sunriseDeltaStr = lengthMsToDeltaStr(sunriseDeltaMs);

  const sunsetDeltaMs = delta(sunMoonInfo.sunset, yesterdaySunMoonInfo.sunset);
  const sunsetDeltaStr = lengthMsToDeltaStr(sunsetDeltaMs);

  return {
    dayDeltaMs,
    dayDeltaMsStr,
    sunriseDeltaMs,
    sunriseDeltaStr,
    sunsetDeltaMs,
    sunsetDeltaStr,
  };
}

function getYearlyDaylightInfo(latitude: number, longitude: number) {
  // Find min/max daylight
  let minMs = Infinity;
  let maxMs = -Infinity;

  for (let i = -1; i < 370; i++) {
    const date = new Date(NOW);
    date.setDate(NOW.getDate() + i);
    const info = getSunMoonInfo(date, latitude, longitude);
    if (info.dayLengthMs < minMs) {
      minMs = info.dayLengthMs;
    }
    if (info.dayLengthMs > maxMs) {
      maxMs = info.dayLengthMs;
    }
  }

  return {
    minMs,
    minStr: lengthMsToHHMM(minMs),
    maxMs,
    maxStr: lengthMsToHHMM(maxMs),
  };
}

//////////
// UTIL //
//////////

function lengthMsToHHMM(lengthMs: number) {
  return format(new Date(lengthMs), `HH"h" mm"m"`, {
    timeZone: "Etc/Utc",
  });
}

function lengthMsToDeltaStr(lengthMs: number) {
  const negative = lengthMs < 0;
  const sign = negative ? "-" : "+";

  if (negative) {
    lengthMs = lengthMs * -1;
  }

  return (
    sign +
    format(new Date(lengthMs), `m"m" ss"s"`, {
      timeZone: "Etc/Utc",
    })
  );
}

// Note that there is no setTimeout in this environment
async function delay(ms: number): Promise<null> {
  return new Promise((resolve) => Timer.schedule(ms, false, () => resolve(null)));
}

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

async function log(message: unknown) {
  console.log(message);

  if (DEVELOPMENT && process.env.LOG_URL) {
    try {
      const req = new Request(process.env.LOG_URL);
      req.method = "POST";
      req.body = JSON.stringify(message);
      await req.loadString();
    } catch (_e) {}
  }
}
