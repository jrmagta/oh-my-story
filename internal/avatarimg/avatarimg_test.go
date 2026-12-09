package avatarimg

import (
	"bytes"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"os"
	"testing"
)

// decoded checks out is a Size × Size image of the given type and returns it.
func decoded(t *testing.T, out []byte, ct, want string) image.Image {
	t.Helper()
	if ct != want {
		t.Fatalf("content type %s, want %s", ct, want)
	}
	m, format, err := image.Decode(bytes.NewReader(out))
	if err != nil || "image/"+format != want {
		t.Fatalf("decode: %s %v", format, err)
	}
	if b := m.Bounds(); b.Dx() != Size || b.Dy() != Size {
		t.Fatalf("size %v", b)
	}
	return m
}

// is reports whether c is near the colour want (JPEG and scaling blur a little).
func is(c color.Color, want color.RGBA) bool {
	r, g, b, _ := c.RGBA()
	near := func(a uint32, w uint8) bool { d := int(a>>8) - int(w); return d > -40 && d < 40 }
	return near(r, want.R) && near(g, want.G) && near(b, want.B)
}

var red, blue = color.RGBA{255, 0, 0, 255}, color.RGBA{0, 0, 255, 255}

// halves is a w × h image, left half red and right half blue (or, with
// topBottom, top half red and bottom half blue).
func halves(w, h int, topBottom bool) *image.RGBA {
	m := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			c := blue
			if (!topBottom && x < w/2) || (topBottom && y < h/2) {
				c = red
			}
			m.Set(x, y, c)
		}
	}
	return m
}

func TestWebPIsCroppedToItsCentre(t *testing.T) {
	data, err := os.ReadFile("testdata/halves.webp") // 60 × 30, left red, right blue
	if err != nil {
		t.Fatal(err)
	}
	out, ct, err := Process(data)
	if err != nil {
		t.Fatal(err)
	}
	m := decoded(t, out, ct, "image/jpeg")
	if !is(m.At(40, 128), red) || !is(m.At(216, 128), blue) {
		t.Errorf("centre square: left %v, right %v", m.At(40, 128), m.At(216, 128))
	}
}

func TestTransparencyKeepsPNG(t *testing.T) {
	var in bytes.Buffer
	if err := png.Encode(&in, image.NewNRGBA(image.Rect(0, 0, 300, 100))); err != nil {
		t.Fatal(err)
	}
	out, ct, err := Process(in.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	if _, _, _, a := decoded(t, out, ct, "image/png").At(128, 128).RGBA(); a != 0 {
		t.Errorf("alpha %d, want transparent", a)
	}
}

// withExif puts an APP1 EXIF segment with the given orientation, and a
// comment standing in for GPS and camera data, after the JPEG's SOI marker.
func withExif(jpg []byte, orientation uint16) []byte {
	tiff := []byte("MM\x00\x2a\x00\x00\x00\x08\x00\x02")
	tiff = binary.BigEndian.AppendUint16(tiff, 0x010F) // Make
	tiff = append(tiff, 0, 2, 0, 0, 0, 4)
	tiff = append(tiff, "GPS!"...)
	tiff = binary.BigEndian.AppendUint16(tiff, 0x0112) // Orientation
	tiff = append(tiff, 0, 3, 0, 0, 0, 1)
	tiff = binary.BigEndian.AppendUint16(tiff, orientation)
	tiff = append(tiff, 0, 0, 0, 0, 0, 0)
	seg := append([]byte("Exif\x00\x00"), tiff...)
	app1 := append([]byte{0xFF, 0xE1}, binary.BigEndian.AppendUint16(nil, uint16(len(seg)+2))...)
	app1 = append(app1, seg...)
	return append(append(append([]byte{}, jpg[:2]...), app1...), jpg[2:]...)
}

func TestJPEGIsTurnedUprightAndLosesItsMetadata(t *testing.T) {
	var in bytes.Buffer
	if err := jpeg.Encode(&in, halves(100, 100, true), &jpeg.Options{Quality: 95}); err != nil {
		t.Fatal(err)
	}
	for o, want := range map[uint16][2]color.RGBA{
		1: {blue, blue}, // as stored: red above blue; sampled left and right on the bottom row
		6: {blue, red},  // turned clockwise: red on the right
		8: {red, blue},  // turned anticlockwise: red on the left
	} {
		if got := orientation(withExif(in.Bytes(), o)); got != int(o) {
			t.Fatalf("orientation %d read as %d", o, got)
		}
		out, ct, err := Process(withExif(in.Bytes(), o))
		if err != nil {
			t.Fatal(err)
		}
		m := decoded(t, out, ct, "image/jpeg")
		if !is(m.At(40, 216), want[0]) || !is(m.At(216, 216), want[1]) {
			t.Errorf("orientation %d: bottom left %v, bottom right %v", o, m.At(40, 216), m.At(216, 216))
		}
		if bytes.Contains(out, []byte("Exif")) || bytes.Contains(out, []byte("GPS!")) {
			t.Errorf("orientation %d: metadata kept", o)
		}
	}
}

// pngHeader is the start of a PNG claiming to be w × h: enough for its config.
func pngHeader(w, h uint32) []byte {
	ihdr := binary.BigEndian.AppendUint32([]byte("IHDR"), w)
	ihdr = binary.BigEndian.AppendUint32(ihdr, h)
	ihdr = append(ihdr, 8, 6, 0, 0, 0)
	out := append([]byte("\x89PNG\r\n\x1a\n"), 0, 0, 0, 13)
	out = append(out, ihdr...)
	return binary.BigEndian.AppendUint32(out, crc32.ChecksumIEEE(ihdr))
}

func TestRefused(t *testing.T) {
	var g bytes.Buffer
	if err := gif.Encode(&g, halves(10, 10, false), nil); err != nil {
		t.Fatal(err)
	}
	for name, c := range map[string]struct {
		data []byte
		want error
	}{
		"GIF":           {g.Bytes(), ErrType},
		"SVG":           {[]byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`), ErrType},
		"text":          {[]byte("hello"), ErrType},
		"broken PNG":    {append(pngHeader(10, 10), "rubbish"...), ErrImage},
		"huge PNG":      {pngHeader(10000, 10000), ErrLarge},
		"zero-size PNG": {pngHeader(0, 10), ErrImage},
	} {
		if _, _, err := Process(c.data); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", name, err, c.want)
		}
	}
}
