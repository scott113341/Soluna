// Values substituted by esbuild's `define` option at build time (see esbuild/)
declare const process: {
  env: {
    NODE_ENV: "development" | "production";
    LOG_URL: string | null;
  };
};

// suncalc3 points to a type definition file that it doesn't actually publish.
// These cover only the parts used in main.ts.
declare module "suncalc3" {
  const SunCalc: {
    getSunTimes(
      date: Date | number,
      lat: number,
      lng: number,
    ): Record<"sunriseStart" | "sunsetEnd", { value: Date }>;

    // `rise`/`set` are NaN when the moon doesn't rise/set that day
    getMoonTimes(
      date: Date | number,
      lat: number,
      lng: number,
      inUTC: boolean,
    ): { rise: Date | number; set: Date | number };

    getMoonIllumination(date: Date | number): {
      fraction: number;
      phase: { emoji: string; name: string };
    };
  };
  export default SunCalc;
}
