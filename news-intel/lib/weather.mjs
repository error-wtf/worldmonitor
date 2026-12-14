/**
 * Maximum-Detail Weather, Marine, Hydrological & Official Warning Engine.
 * Integrates:
 *   - Open-Meteo Forecast API (Current 16+ metrics, 72h hourly, 14-day daily)
 *   - Open-Meteo Air Quality & Pollen API (EU-AQI, PM2.5, PM10, NO2, O3, Pollen)
 *   - Open-Meteo Marine API (Wave height, period, direction, swell, sea surface temp, 72h forecast)
 *   - DWD Official Warnings JSON (Sturmflut, Unwetter, Frost, Starkregen, Hitze, Wind)
 *   - PEGELONLINE WSV REST API (Live official water levels & trends: Ostsee Stralsund/Sassnitz/Warnemünde/Greifswald-Wieck/Barhöft/Koserow, Rhein, Main, Elbe)
 *
 * Strict Provenance Policy:
 *   Never fabricates weather values. Clearly separates:
 *   OFFICIAL_MEASUREMENT | OFFICIAL_WARNING | MODEL_FORECAST | UNAVAILABLE
 */

const UA = 'ExitMatrixWeatherIntel/2.0 (+https://exit-matrix.net/wetter)';

export const WMO_DE = {
  0: ['Klar', '☀️'], 1: ['Überwiegend klar', '🌤️'], 2: ['Teilweise bewölkt', '⛅'], 3: ['Bedeckt', '☁️'],
  45: ['Nebel', '🌫️'], 48: ['Reifnebel', '🌫️'],
  51: ['Leichter Nieselregen', '🌦️'], 53: ['Nieselregen', '🌦️'], 55: ['Starker Nieselregen', '🌧️'],
  56: ['Gefrierender Nieselregen', '🧊'], 57: ['Starker gefrierender Nieselregen', '🧊'],
  61: ['Leichter Regen', '🌧️'], 63: ['Regen', '🌧️'], 65: ['Starkregen', '🌧️'],
  66: ['Gefrierender Regen (Glatteis)', '🧊'], 67: ['Starker gefrierender Regen', '🧊'],
  71: ['Leichter Schneefall', '🌨️'], 73: ['Schneefall', '❄️'], 75: ['Starker Schneefall', '❄️'],
  77: ['Schneegriesel', '🌨️'],
  80: ['Leichte Regenschauer', '🌦️'], 81: ['Regenschauer', '🌧️'], 82: ['Heftige Regenschauer', '⛈️'],
  85: ['Leichte Schneeschauer', '🌨️'], 86: ['Starke Schneeschauer', '❄️'],
  95: ['Gewitter', '⛈️'], 96: ['Gewitter mit Hagel', '⛈️'], 99: ['Schweres Gewitter mit Hagel', '⛈️'],
};

export function degToCompass(deg) {
  if (typeof deg !== 'number' || Number.isNaN(deg)) return '—';
  const dirs = ['N', 'NNO', 'NO', 'ONO', 'O', 'OSO', 'SO', 'SSO', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
}

export function aqiLabel(aqi) {
  if (typeof aqi !== 'number') return 'Nicht verfügbar';
  if (aqi <= 20) return 'Sehr gut';
  if (aqi <= 40) return 'Gut';
  if (aqi <= 60) return 'Mäßig';
  if (aqi <= 80) return 'Schlecht';
  if (aqi <= 100) return 'Sehr schlecht';
  return 'Extrem belastet';
}

async function fetchJson(url, timeoutMs = 10000) {
  const r = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export class WeatherIntel {
  constructor(db) {
    this.db = db;
    this.dwdCache = { at: 0, warnings: [], error: null };
  }

  async getDwdWarnings(regionFilter = null) {
    const TTL = 10 * 60 * 1000;
    if (!this.dwdCache.at || Date.now() - this.dwdCache.at > TTL) {
      try {
        const raw = await fetchJson('https://s3.eu-central-1.amazonaws.com/app-prod-static.warnwetter.de/v16/warnings.json', 10000);
        const list = [];
        for (const [warncellId, items] of Object.entries(raw.warnings || {})) {
          for (const w of Array.isArray(items) ? items : []) {
            list.push({
              warncellId,
              regionName: w.regionName || '',
              state: w.state || '',
              event: w.event || '',
              headline: w.headline || w.event || '',
              description: w.description || '',
              instruction: w.instruction || '',
              level: Number(w.level) || 1,
              type: w.type,
              start: w.start ? new Date(w.start).toISOString() : null,
              end: w.end ? new Date(w.end).toISOString() : null,
              provenance: 'OFFICIAL_WARNING',
              source: 'Deutscher Wetterdienst (DWD)',
              sourceUrl: 'https://www.dwd.de/DE/wetter/warnungen/warnWetter_node.html',
            });
          }
        }
        // Deduplicate by headline + regionName
        const seen = new Set();
        const dedup = [];
        for (const w of list.sort((a, b) => b.level - a.level)) {
          const k = `${w.regionName}|${w.headline}`;
          if (seen.has(k)) continue;
          seen.add(k);
          dedup.push(w);
        }
        this.dwdCache = { at: Date.now(), warnings: dedup, error: null };
      } catch (e) {
        this.dwdCache.error = e.message;
      }
    }
    const all = this.dwdCache.warnings || [];
    if (!regionFilter || regionFilter === 'Deutschland') {
      return { warnings: all.slice(0, 20), totalGermany: all.length, updatedAt: this.dwdCache.at ? new Date(this.dwdCache.at).toISOString() : null, error: this.dwdCache.error };
    }
    const rf = regionFilter.toLowerCase();
    const matched = all.filter(w =>
      w.regionName.toLowerCase().includes(rf) ||
      w.state.toLowerCase().includes(rf) ||
      (rf.includes('vorpommern') && (w.regionName.toLowerCase().includes('ostsee') || w.regionName.toLowerCase().includes('rügen') || w.regionName.toLowerCase().includes('stralsund'))) ||
      (rf.includes('rostock') && w.regionName.toLowerCase().includes('ostsee'))
    );
    return { warnings: matched.slice(0, 15), totalGermany: all.length, updatedAt: this.dwdCache.at ? new Date(this.dwdCache.at).toISOString() : null, error: this.dwdCache.error };
  }

  async getPegelStations(stations = []) {
    if (!stations || !stations.length) return [];
    const results = await Promise.all(stations.map(async st => {
      const ck = `pegel:${st.uuid}`;
      const cached = this.db?.getWeatherCache(ck, 10 * 60 * 1000);
      if (cached && !cached.stale && cached.data) return cached.data;
      try {
        const d = await fetchJson(`https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations/${st.uuid}/W/currentmeasurement.json`, 8000);
        const trendMap = { '-1': 'fallend ↘', 0: 'gleichbleibend →', 1: 'steigend ↗' };
        // Ostsee: normal mean sea level is ~500 cm PNP (NHN); >=600 cm = leichte Sturmflut, >=625 = mittlere, >=650 = schwere
        let stormSurgeLevel = null;
        if ((st.water || '').toLowerCase() === 'ostsee' && typeof d.value === 'number') {
          const cmOverMean = d.value - 500;
          if (cmOverMean >= 150) stormSurgeLevel = 'SCHWERE STURMFLUT';
          else if (cmOverMean >= 125) stormSurgeLevel = 'MITTLERE STURMFLUT';
          else if (cmOverMean >= 100) stormSurgeLevel = 'STURMFLUT';
          else if (cmOverMean >= 60) stormSurgeLevel = 'Erhöhter Wasserstand';
          else if (cmOverMean <= -60) stormSurgeLevel = 'Niedrigwasser';
          else stormSurgeLevel = 'Normalbereich Ostsee';
        }
        const out = {
          name: st.name,
          water: st.water,
          uuid: st.uuid,
          valueCm: d.value,
          cmOverMean: (st.water || '').toLowerCase() === 'ostsee' && typeof d.value === 'number' ? Math.round(d.value - 500) : null,
          trend: trendMap[String(d.trend)] || 'aktuell',
          stateMnwMhw: d.stateMnwMhw || null,
          stormSurgeLevel,
          timestamp: d.timestamp || null,
          provenance: 'OFFICIAL_MEASUREMENT',
          source: 'PEGELONLINE (WSV)',
          sourceUrl: `https://www.pegelonline.wsv.de/gast/stammdaten?pegelnr=${st.uuid}`,
          ok: true,
        };
        this.db?.setWeatherCache(ck, out);
        return out;
      } catch (e) {
        if (cached?.data) return { ...cached.data, stale: true };
        return { name: st.name, water: st.water, uuid: st.uuid, ok: false, error: e.message, provenance: 'UNAVAILABLE', source: 'PEGELONLINE (WSV)' };
      }
    }));
    return results;
  }

  async getFullWeather({ place, lat, lon, coastal = false, dwdRegion = null, pegelStations = [], marineLat = null, marineLon = null, seaRegion = null, marineStations = [] }) {
    const latR = Number(lat).toFixed(3);
    const lonR = Number(lon).toFixed(3);
    const mLat = marineLat != null ? Number(marineLat) : Number(lat);
    const mLon = marineLon != null ? Number(marineLon) : Number(lon);
    const isMed = seaRegion === 'mediterranean';
    const ck = `wx:v3:${latR}:${lonR}:${coastal ? 1 : 0}:${mLat.toFixed(2)}:${mLon.toFixed(2)}:${marineStations.length}`;
    const cached = this.db?.getWeatherCache(ck, 15 * 60 * 1000);

    let forecast = null;
    let airQuality = null;
    let marine = null;
    let multiMarine = [];
    let forecastErr = null;

    if (cached && !cached.stale && cached.data) {
      ({ forecast, airQuality, marine, multiMarine = [] } = cached.data);
    } else {
      const fParams = new URLSearchParams({
        latitude: String(lat),
        longitude: String(lon),
        timezone: 'auto',
        forecast_days: '14',
        current: [
          'temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'is_day',
          'precipitation', 'rain', 'showers', 'snowfall', 'weather_code',
          'cloud_cover', 'pressure_msl', 'surface_pressure',
          'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m',
          'dew_point_2m', 'visibility', 'snow_depth',
        ].join(','),
        hourly: [
          'temperature_2m', 'apparent_temperature', 'precipitation_probability',
          'precipitation', 'weather_code', 'wind_speed_10m', 'wind_gusts_10m',
          'cloud_cover', 'freezing_level_height', 'uv_index',
        ].join(','),
        daily: [
          'weather_code', 'temperature_2m_max', 'temperature_2m_min',
          'apparent_temperature_max', 'apparent_temperature_min',
          'sunrise', 'sunset', 'daylight_duration', 'uv_index_max',
          'precipitation_sum', 'rain_sum', 'snowfall_sum',
          'precipitation_probability_max', 'wind_speed_10m_max', 'wind_gusts_10m_max',
          'wind_direction_10m_dominant',
        ].join(','),
      });

      const aqParams = new URLSearchParams({
        latitude: String(lat),
        longitude: String(lon),
        timezone: 'auto',
        current: 'european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,uv_index,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,ragweed_pollen',
      });

      const tasks = [
        fetchJson(`https://api.open-meteo.com/v1/forecast?${fParams}`, 12000).then(d => { forecast = d; }).catch(e => { forecastErr = e.message; }),
        fetchJson(`https://air-quality-api.open-meteo.com/v1/air-quality?${aqParams}`, 9000).then(d => { airQuality = d; }).catch(() => { airQuality = null; }),
      ];

      if (coastal) {
        const mParams = new URLSearchParams({
          latitude: String(mLat),
          longitude: String(mLon),
          timezone: 'auto',
          forecast_days: '7',
          current: 'wave_height,wave_direction,wave_period,wind_wave_height,swell_wave_height,sea_surface_temperature',
          hourly: 'wave_height,wave_period,sea_surface_temperature',
          daily: 'wave_height_max,wave_period_max,wave_direction_dominant',
        });
        tasks.push(
          fetchJson(`https://marine-api.open-meteo.com/v1/marine?${mParams}`, 10000).then(d => { marine = d; }).catch(() => { marine = null; })
        );
        if (Array.isArray(marineStations) && marineStations.length) {
          const stResults = new Array(marineStations.length).fill(null);
          marineStations.forEach((ms, idx) => {
            const mp = new URLSearchParams({
              latitude: String(ms.lat),
              longitude: String(ms.lon),
              timezone: 'auto',
              forecast_days: '3',
              current: 'wave_height,wave_direction,wave_period,wind_wave_height,swell_wave_height,sea_surface_temperature',
              daily: 'wave_height_max',
            });
            tasks.push(
              fetchJson(`https://marine-api.open-meteo.com/v1/marine?${mp}`, 9000)
                .then(d => {
                  const c = d?.current;
                  if (c && c.wave_height != null) {
                    stResults[idx] = {
                      name: ms.name,
                      water: ms.water || 'Mittelmeer',
                      waveHeightM: c.wave_height,
                      waveDirection: degToCompass(c.wave_direction),
                      wavePeriodS: c.wave_period,
                      swellWaveHeightM: c.swell_wave_height,
                      seaSurfaceTempC: c.sea_surface_temperature,
                      maxWaveTodayM: d?.daily?.wave_height_max?.[0] ?? null,
                    };
                  }
                })
                .catch(() => {})
            );
          });
          await Promise.allSettled(tasks);
          multiMarine = stResults.filter(Boolean);
        } else {
          await Promise.allSettled(tasks);
        }
      } else {
        await Promise.allSettled(tasks);
      }

      if (forecast) {
        this.db?.setWeatherCache(ck, { forecast, airQuality, marine, multiMarine });
      } else if (cached?.data) {
        ({ forecast, airQuality, marine, multiMarine = [] } = cached.data);
      }
    }

    const [dwd, pegel] = await Promise.all([
      dwdRegion ? this.getDwdWarnings(dwdRegion) : Promise.resolve({ warnings: [], totalGermany: 0, updatedAt: null }),
      this.getPegelStations(pegelStations),
    ]);

    const cur = forecast?.current || null;
    const wmo = cur ? (WMO_DE[cur.weather_code] || [`Code ${cur.weather_code}`, '🌤️']) : ['Nicht verfügbar', '❓'];

    // Build 72h hourly slice starting from current hour
    const hourly = [];
    if (forecast?.hourly?.time) {
      const nowIsoHour = new Date().toISOString().slice(0, 13);
      let startIdx = forecast.hourly.time.findIndex(t => t >= nowIsoHour);
      if (startIdx < 0) startIdx = 0;
      const h = forecast.hourly;
      for (let i = startIdx; i < Math.min(startIdx + 72, h.time.length); i++) {
        hourly.push({
          time: h.time[i],
          temp: h.temperature_2m?.[i] ?? null,
          feels: h.apparent_temperature?.[i] ?? null,
          pop: h.precipitation_probability?.[i] ?? null,
          precip: h.precipitation?.[i] ?? null,
          code: h.weather_code?.[i] ?? null,
          wind: h.wind_speed_10m?.[i] ?? null,
          gusts: h.wind_gusts_10m?.[i] ?? null,
          clouds: h.cloud_cover?.[i] ?? null,
          freezingLevel: h.freezing_level_height?.[i] ?? null,
          uv: h.uv_index?.[i] ?? null,
        });
      }
    }

    const daily = [];
    if (forecast?.daily?.time) {
      const d = forecast.daily;
      for (let i = 0; i < d.time.length; i++) {
        const w = WMO_DE[d.weather_code?.[i]] || ['—', '🌤️'];
        daily.push({
          date: d.time[i],
          code: d.weather_code?.[i] ?? null,
          label: w[0],
          icon: w[1],
          tempMax: d.temperature_2m_max?.[i] ?? null,
          tempMin: d.temperature_2m_min?.[i] ?? null,
          feelsMax: d.apparent_temperature_max?.[i] ?? null,
          feelsMin: d.apparent_temperature_min?.[i] ?? null,
          sunrise: d.sunrise?.[i] ?? null,
          sunset: d.sunset?.[i] ?? null,
          daylightHours: typeof d.daylight_duration?.[i] === 'number' ? +(d.daylight_duration[i] / 3600).toFixed(1) : null,
          uvMax: d.uv_index_max?.[i] ?? null,
          precipSum: d.precipitation_sum?.[i] ?? null,
          rainSum: d.rain_sum?.[i] ?? null,
          snowSum: d.snowfall_sum?.[i] ?? null,
          popMax: d.precipitation_probability_max?.[i] ?? null,
          windMax: d.wind_speed_10m_max?.[i] ?? null,
          gustsMax: d.wind_gusts_10m_max?.[i] ?? null,
          windDir: degToCompass(d.wind_direction_10m_dominant?.[i]),
          frostRisk: typeof d.temperature_2m_min?.[i] === 'number' && d.temperature_2m_min[i] <= 0.5,
          thunderRisk: [95, 96, 99].includes(d.weather_code?.[i]),
        });
      }
    }

    const aqc = airQuality?.current || null;
    const mc = marine?.current || null;
    const seaStateLabel = (h) => {
      if (typeof h !== 'number') return '—';
      if (h < 0.1) return 'Spiegelglatt (0–1)';
      if (h < 0.5) return 'Schwach bewegt (2)';
      if (h < 1.25) return 'Leicht bewegt (3)';
      if (h < 2.5) return 'Mäßig bewegt (4)';
      if (h < 4.0) return 'Grob (5)';
      if (h < 6.0) return 'Sehr grob (6)';
      return 'Hoch / Sturmsee (7+)';
    };

    return {
      place,
      coords: { lat: Number(lat), lon: Number(lon) },
      coastal,
      seaRegion: isMed ? 'mediterranean' : (coastal ? 'ostsee' : null),
      updatedAt: new Date().toISOString(),
      available: Boolean(cur),
      error: forecastErr,
      provenance: {
        forecast: cur ? 'MODEL_FORECAST (Open-Meteo DWD-ICON / ECMWF)' : 'UNAVAILABLE',
        warnings: dwd.warnings.length ? 'OFFICIAL_WARNING (Deutscher Wetterdienst)' : (isMed ? 'OFFICIAL_LINKS (ARPAS / Protezione Civile Sardegna)' : 'OFFICIAL_WARNING (DWD geprüft — keine Warnung aktiv)'),
        hydrology: pegel.some(p => p.ok) ? 'OFFICIAL_MEASUREMENT (PEGELONLINE WSV)' : (pegelStations.length ? 'UNAVAILABLE' : 'NOT_APPLICABLE'),
        marine: mc ? (isMed ? 'MODEL_FORECAST (Open-Meteo Marine · Mittelmeer / Sardinien)' : 'MODEL_FORECAST (Open-Meteo Marine · Ostsee/Küste)') : (coastal ? 'UNAVAILABLE' : 'NOT_APPLICABLE'),
        airQuality: aqc ? 'MODEL_FORECAST (Open-Meteo CAMS EU-AQI)' : 'UNAVAILABLE',
      },
      current: cur ? {
        temp: cur.temperature_2m,
        feels: cur.apparent_temperature,
        humidity: cur.relative_humidity_2m,
        pressureMsl: cur.pressure_msl,
        dewPoint: cur.dew_point_2m,
        windSpeed: cur.wind_speed_10m,
        windDirection: cur.wind_direction_10m,
        windCompass: degToCompass(cur.wind_direction_10m),
        windGusts: cur.wind_gusts_10m,
        cloudCover: cur.cloud_cover,
        visibilityKm: typeof cur.visibility === 'number' ? +(cur.visibility / 1000).toFixed(1) : null,
        precipitation: cur.precipitation,
        rain: cur.rain,
        snowfall: cur.snowfall,
        snowDepthCm: typeof cur.snow_depth === 'number' ? +(cur.snow_depth * 100).toFixed(1) : null,
        weatherCode: cur.weather_code,
        condition: wmo[0],
        icon: wmo[1],
        isDay: Boolean(cur.is_day),
        frost: typeof cur.temperature_2m === 'number' && cur.temperature_2m <= 0,
        glazeRisk: [56, 57, 66, 67].includes(cur.weather_code) || (cur.temperature_2m <= 0.5 && cur.precipitation > 0),
        sunrise: daily[0]?.sunrise || null,
        sunset: daily[0]?.sunset || null,
        daylightHours: daily[0]?.daylightHours || null,
        uvMaxToday: daily[0]?.uvMax ?? null,
      } : null,
      airQuality: aqc ? {
        europeanAqi: aqc.european_aqi,
        label: aqiLabel(aqc.european_aqi),
        pm25: aqc.pm2_5,
        pm10: aqc.pm10,
        no2: aqc.nitrogen_dioxide,
        ozone: aqc.ozone,
        uvIndex: aqc.uv_index,
        pollen: {
          alder: aqc.alder_pollen,
          birch: aqc.birch_pollen,
          grass: aqc.grass_pollen,
          mugwort: aqc.mugwort_pollen,
          ragweed: aqc.ragweed_pollen,
        },
      } : null,
      marine: mc ? {
        seaRegion: seaRegion || (isMed ? 'mediterranean' : 'ostsee'),
        seaState: seaStateLabel(mc.wave_height),
        waveHeightM: mc.wave_height,
        wavePeriodS: mc.wave_period,
        waveDirection: degToCompass(mc.wave_direction),
        windWaveHeightM: mc.wind_wave_height,
        swellWaveHeightM: mc.swell_wave_height,
        seaSurfaceTempC: mc.sea_surface_temperature,
        dailyMaxWaves: (marine?.daily?.time || []).slice(0, 5).map((t, i) => ({
          date: t,
          maxWaveM: marine.daily.wave_height_max?.[i] ?? null,
          maxPeriodS: marine.daily.wave_period_max?.[i] ?? null,
          dir: degToCompass(marine.daily.wave_direction_dominant?.[i]),
        })),
        coasts: multiMarine || [],
      } : null,
      dwdWarnings: dwd.warnings,
      dwdTotalGermany: dwd.totalGermany,
      pegel,
      hourly,
      daily,
      radarEmbedUrl: `https://embed.windy.com/embed.html?type=map&location=coordinates&metricRain=mm&metricTemp=%C2%B0C&metricWind=km/h&zoom=${coastal ? 8 : 7}&overlay=${(isMed || ['italy', 'france', 'spain'].includes(seaRegion)) ? 'waves' : 'radar'}&product=${(isMed || ['italy', 'france', 'spain'].includes(seaRegion)) ? 'ecmwfWaves' : 'radar'}&level=surface&lat=${latR}&lon=${lonR}`,
      windEmbedUrl: `https://embed.windy.com/embed.html?type=map&location=coordinates&metricRain=mm&metricTemp=%C2%B0C&metricWind=km/h&zoom=${coastal ? 8 : 7}&overlay=${coastal ? 'waves' : 'wind'}&product=ecmwf&level=surface&lat=${latR}&lon=${lonR}`,
      externalLinks: seaRegion === 'mediterranean' ? [
        { label: 'ARPAS Sardegna Meteo', url: 'https://www.sar.sardegna.it/' },
        { label: 'Meteomar Italia', url: 'https://www.meteoam.it/it/meteomar' },
        { label: 'Protezione Civile', url: 'https://www.sardegnaambiente.it/protezionecivile/' },
        { label: 'Open-Meteo Marine', url: 'https://open-meteo.com/en/docs/marine-weather-api' },
      ] : seaRegion === 'italy' || /italia|torino|piemonte/i.test(place || '') ? [
        { label: 'MeteoAM Italia', url: 'https://www.meteoam.it/' },
        { label: 'Protezione Civile', url: 'https://mappe.protezionecivile.gov.it/' },
        { label: 'Meteomar', url: 'https://www.meteoam.it/it/meteomar' },
        { label: 'Open-Meteo', url: 'https://open-meteo.com/' },
      ] : seaRegion === 'france' || /paris|france/i.test(place || '') ? [
        { label: 'Météo-France Vigilance', url: 'https://vigilance.meteofrance.fr/' },
        { label: 'Météo-France Marine', url: 'https://meteofrance.com/meteo-marine' },
        { label: 'SHOM Marées', url: 'https://maree.shom.fr/' },
        { label: 'Open-Meteo', url: 'https://open-meteo.com/' },
      ] : seaRegion === 'spain' || /madrid|españa/i.test(place || '') ? [
        { label: 'AEMET Avisos', url: 'https://www.aemet.es/es/eltiempo/prediccion/avisos' },
        { label: 'AEMET Marítima', url: 'https://www.aemet.es/es/eltiempo/prediccion/maritima' },
        { label: 'Puertos del Estado', url: 'https://portus.puertos.es/' },
        { label: 'Open-Meteo', url: 'https://open-meteo.com/' },
      ] : [
        { label: 'DWD Warnkarte', url: 'https://www.dwd.de/DE/wetter/warnungen/warnWetter_node.html' },
        { label: 'Open-Meteo', url: 'https://open-meteo.com/' },
        ...(coastal ? [
          { label: 'BSH Wasserstand Ostsee', url: 'https://wasserstand-ostsee.bsh.de/' },
          { label: 'DWD Seewetterbericht', url: 'https://www.dwd.de/DE/leistungen/seewetterbericht/seewetterbericht.html' },
        ] : []),
        ...(pegel.length ? [{ label: 'PEGELONLINE (WSV)', url: 'https://www.pegelonline.wsv.de/' }] : []),
      ],
    };
  }
}
