// Package avatarimg turns an uploaded picture into an avatar (docs/M7.md): a
// PNG, JPEG or WebP is cropped to its centre square, turned upright from its
// EXIF orientation, scaled to 256 px and encoded again, so nothing but the
// pixels survives (no EXIF, GPS or comments).
package avatarimg

import (
	"bytes"
	"encoding/binary"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"net/http"

	"golang.org/x/image/draw"
	"golang.org/x/image/webp"
)

const (
	// MaxBytes bounds an upload.
	MaxBytes = 2 << 20
	// Size is the side of every avatar image, in pixels.
	Size = 256
	// maxPixels refuses images that are small files but huge once decoded.
	maxPixels = 40_000_000
)

var (
	ErrType  = errors.New("an avatar image must be a PNG, JPEG or WebP")
	ErrImage = errors.New("the image could not be read")
	ErrLarge = errors.New("the image is too large: at most 40 megapixels")
)

type codec struct {
	decode func(r *bytes.Reader) (image.Image, error)
	config func(r *bytes.Reader) (image.Config, error)
}

var codecs = map[string]codec{
	"image/png":  {func(r *bytes.Reader) (image.Image, error) { return png.Decode(r) }, func(r *bytes.Reader) (image.Config, error) { return png.DecodeConfig(r) }},
	"image/jpeg": {func(r *bytes.Reader) (image.Image, error) { return jpeg.Decode(r) }, func(r *bytes.Reader) (image.Config, error) { return jpeg.DecodeConfig(r) }},
	"image/webp": {func(r *bytes.Reader) (image.Image, error) { return webp.Decode(r) }, func(r *bytes.Reader) (image.Config, error) { return webp.DecodeConfig(r) }},
}

// Process makes an avatar of data: a 256 px square, as JPEG (quality 85) or,
// when it has any transparency, PNG. The type is sniffed from the bytes.
func Process(data []byte) (out []byte, contentType string, err error) {
	c, ok := codecs[http.DetectContentType(data)]
	if !ok {
		return nil, "", ErrType
	}
	cfg, err := c.config(bytes.NewReader(data))
	if err != nil || cfg.Width < 1 || cfg.Height < 1 {
		return nil, "", ErrImage
	}
	if cfg.Width*cfg.Height > maxPixels {
		return nil, "", ErrLarge
	}
	src, err := c.decode(bytes.NewReader(data))
	if err != nil {
		return nil, "", ErrImage
	}

	b := src.Bounds()
	side := min(b.Dx(), b.Dy())
	crop := image.Rect(0, 0, side, side).Add(b.Min).Add(image.Pt((b.Dx()-side)/2, (b.Dy()-side)/2))
	dst := image.NewNRGBA(image.Rect(0, 0, Size, Size))
	draw.CatmullRom.Scale(dst, dst.Bounds(), src, crop, draw.Src, nil)
	dst = orient(dst, orientation(data))

	var buf bytes.Buffer
	if dst.Opaque() {
		err, contentType = jpeg.Encode(&buf, dst, &jpeg.Options{Quality: 85}), "image/jpeg"
	} else {
		err, contentType = png.Encode(&buf, dst), "image/png"
	}
	return buf.Bytes(), contentType, err
}

// orient turns the square m upright from EXIF orientation o (1 to 8; anything
// else leaves it as it is).
func orient(m *image.NRGBA, o int) *image.NRGBA {
	if o < 2 || o > 8 {
		return m
	}
	n := m.Bounds().Dx()
	out := image.NewNRGBA(m.Bounds())
	for y := range n {
		for x := range n {
			sx, sy := x, y
			switch o {
			case 2: // mirrored
				sx = n - 1 - x
			case 3: // upside down
				sx, sy = n-1-x, n-1-y
			case 4: // mirrored upside down
				sy = n - 1 - y
			case 5: // transposed
				sx, sy = y, x
			case 6: // turned a quarter anticlockwise: turn it clockwise
				sx, sy = y, n-1-x
			case 7: // transversed
				sx, sy = n-1-y, n-1-x
			case 8: // turned a quarter clockwise: turn it anticlockwise
				sx, sy = n-1-y, x
			}
			out.SetNRGBA(x, y, m.NRGBAAt(sx, sy))
		}
	}
	return out
}

// orientation reads the EXIF orientation tag of a JPEG, or 1 when it has
// none or the data is anything else.
func orientation(data []byte) int {
	if len(data) < 4 || data[0] != 0xFF || data[1] != 0xD8 {
		return 1
	}
	for i := 2; i+4 <= len(data); {
		if data[i] != 0xFF {
			return 1
		}
		marker := data[i+1]
		size := int(binary.BigEndian.Uint16(data[i+2:]))
		if marker == 0xDA || size < 2 || i+2+size > len(data) {
			return 1 // the image data starts, or the segment is broken
		}
		seg := data[i+4 : i+2+size]
		if marker == 0xE1 && len(seg) > 6 && string(seg[:6]) == "Exif\x00\x00" {
			return tiffOrientation(seg[6:])
		}
		i += 2 + size
	}
	return 1
}

// tiffOrientation finds tag 0x0112 in the first IFD of an EXIF TIFF block.
func tiffOrientation(t []byte) int {
	if len(t) < 8 {
		return 1
	}
	var bo binary.ByteOrder
	switch string(t[:2]) {
	case "II":
		bo = binary.LittleEndian
	case "MM":
		bo = binary.BigEndian
	default:
		return 1
	}
	ifd := int(bo.Uint32(t[4:]))
	if ifd < 8 || ifd+2 > len(t) {
		return 1
	}
	count := int(bo.Uint16(t[ifd:]))
	for e := ifd + 2; e+12 <= len(t) && count > 0; e, count = e+12, count-1 {
		if bo.Uint16(t[e:]) == 0x0112 && bo.Uint16(t[e+2:]) == 3 { // SHORT
			return int(bo.Uint16(t[e+8:]))
		}
	}
	return 1
}
