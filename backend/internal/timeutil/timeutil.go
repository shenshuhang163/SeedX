package timeutil

import "time"

var beijingLocation = time.FixedZone("CST", 8*60*60)

func BeijingLocation() *time.Location {
	return beijingLocation
}

func InBeijing(value time.Time) time.Time {
	return value.In(beijingLocation)
}

func FormatBeijing(value time.Time, layout string) string {
	return InBeijing(value).Format(layout)
}

func ParseBeijing(layout, value string) (time.Time, error) {
	return time.ParseInLocation(layout, value, beijingLocation)
}

// KlineBucketStart aligns chart buckets to Beijing civil time. Calendar buckets
// cannot be implemented with time.Truncate because days, weeks and months are not
// all fixed durations from Go's UTC zero time.
func KlineBucketStart(value time.Time, interval string) time.Time {
	value = InBeijing(value)
	year, month, day := value.Date()
	switch interval {
	case "1m":
		return time.Date(year, month, day, value.Hour(), value.Minute(), 0, 0, beijingLocation)
	case "5m":
		return time.Date(year, month, day, value.Hour(), value.Minute()/5*5, 0, 0, beijingLocation)
	case "15m":
		return time.Date(year, month, day, value.Hour(), value.Minute()/15*15, 0, 0, beijingLocation)
	case "1h":
		return time.Date(year, month, day, value.Hour(), 0, 0, 0, beijingLocation)
	case "4h":
		return time.Date(year, month, day, value.Hour()/4*4, 0, 0, 0, beijingLocation)
	case "1d":
		return time.Date(year, month, day, 0, 0, 0, 0, beijingLocation)
	case "1w":
		start := time.Date(year, month, day, 0, 0, 0, 0, beijingLocation)
		daysSinceMonday := (int(start.Weekday()) + 6) % 7
		return start.AddDate(0, 0, -daysSinceMonday)
	case "1mo":
		return time.Date(year, month, 1, 0, 0, 0, 0, beijingLocation)
	default:
		return time.Date(year, month, day, value.Hour(), 0, 0, 0, beijingLocation)
	}
}

func NextKlineBucket(value time.Time, interval string) time.Time {
	value = KlineBucketStart(value, interval)
	switch interval {
	case "1m":
		return value.Add(time.Minute)
	case "5m":
		return value.Add(5 * time.Minute)
	case "15m":
		return value.Add(15 * time.Minute)
	case "1h":
		return value.Add(time.Hour)
	case "4h":
		return value.Add(4 * time.Hour)
	case "1d":
		return value.AddDate(0, 0, 1)
	case "1w":
		return value.AddDate(0, 0, 7)
	case "1mo":
		return value.AddDate(0, 1, 0)
	default:
		return value.Add(time.Hour)
	}
}

func ShiftKlineBucket(value time.Time, interval string, steps int) time.Time {
	value = KlineBucketStart(value, interval)
	if steps == 0 {
		return value
	}
	if interval == "1mo" {
		return value.AddDate(0, steps, 0)
	}
	if interval == "1w" || interval == "1d" {
		days := steps
		if interval == "1w" {
			days *= 7
		}
		return value.AddDate(0, 0, days)
	}
	duration := map[string]time.Duration{
		"1m": time.Minute, "5m": 5 * time.Minute, "15m": 15 * time.Minute,
		"1h": time.Hour, "4h": 4 * time.Hour,
	}[interval]
	if duration == 0 {
		duration = time.Hour
	}
	return value.Add(time.Duration(steps) * duration)
}
