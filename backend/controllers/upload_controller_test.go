package controllers

import "testing"

func TestLogoUploadTypesPermanentlyRejectSVG(t *testing.T) {
	if _, ok := allowedLogoTypes[".svg"]; ok {
		t.Fatal("SVG must never be accepted by the logo upload endpoint")
	}
	for _, ext := range []string{".jpg", ".jpeg", ".png", ".gif", ".webp"} {
		if _, ok := allowedLogoTypes[ext]; !ok {
			t.Fatalf("expected raster logo extension %s to be allowed", ext)
		}
	}
}
