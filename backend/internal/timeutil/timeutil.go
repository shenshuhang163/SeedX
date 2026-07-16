package timeutil

import "time"

var beijingLocation = time.FixedZone("CST", 8*60*60)

func InBeijing(value time.Time) time.Time {
	return value.In(beijingLocation)
}

func FormatBeijing(value time.Time, layout string) string {
	return InBeijing(value).Format(layout)
}

func ParseBeijing(layout, value string) (time.Time, error) {
	return time.ParseInLocation(layout, value, beijingLocation)
}
