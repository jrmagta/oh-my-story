package jira

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"strings"
)

// KeySize is the length of OMS_JIRA_ENCRYPTION_KEY once base64-decoded.
const KeySize = 32

// ParseKey decodes OMS_JIRA_ENCRYPTION_KEY: 32 random bytes in standard
// base64, as `openssl rand -base64 32` prints them.
func ParseKey(s string) ([]byte, error) {
	k, err := base64.StdEncoding.DecodeString(strings.TrimSpace(s))
	if err != nil || len(k) != KeySize {
		return nil, errors.New("OMS_JIRA_ENCRYPTION_KEY must be 32 bytes in base64, such as the output of `openssl rand -base64 32`")
	}
	return k, nil
}

// Sealer encrypts Jira tokens at rest with AES-256-GCM.
type Sealer struct{ aead cipher.AEAD }

func NewSealer(key []byte) (*Sealer, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &Sealer{aead}, nil
}

// ErrUnseal means a sealed token can't be opened: the key changed, or it was
// sealed for something else.
var ErrUnseal = errors.New("the saved Jira token can't be read with this server's OMS_JIRA_ENCRYPTION_KEY; enter the token again")

// Seal returns nonce || ciphertext. bound (such as the workspace id) must be
// given again to Open, so a sealed value can't be moved elsewhere.
func (s *Sealer) Seal(plain string, bound []byte) []byte {
	nonce := make([]byte, s.aead.NonceSize())
	_, _ = rand.Read(nonce)
	return s.aead.Seal(nonce, nonce, []byte(plain), bound)
}

func (s *Sealer) Open(sealed, bound []byte) (string, error) {
	n := s.aead.NonceSize()
	if len(sealed) < n {
		return "", ErrUnseal
	}
	plain, err := s.aead.Open(nil, sealed[:n], sealed[n:], bound)
	if err != nil {
		return "", ErrUnseal
	}
	return string(plain), nil
}
