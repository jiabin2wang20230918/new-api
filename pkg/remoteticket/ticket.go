// Package remoteticket signs the short-lived Ed25519 session tickets that the
// TokenLink remote session gateway verifies with the matching public key.
//
// Format: base64url(JSON claims) "." base64url(Ed25519 signature). The
// signature covers the ASCII bytes of the first segment, so verification never
// depends on JSON canonicalisation. The claims layout, field names and limits
// must stay byte-compatible with the gateway's ticket package; the tests pin a
// golden vector produced by that package.
package remoteticket

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

// MaxLifetime is the longest exp-iat the gateway accepts.
const MaxLifetime = 60 * time.Second

const (
	ModeNew    = "new"
	ModeAttach = "attach"
	PermRW     = "rw"

	sessionIDPrefix = "rs_"
)

// Claims carried by a ticket. Field order and tags match the gateway.
type Claims struct {
	Iss   string `json:"iss"`
	Aud   string `json:"aud,omitempty"`
	Sub   string `json:"sub"`
	Tok   string `json:"tok,omitempty"`
	Board string `json:"board"`
	SID   string `json:"sid"`
	Mode  string `json:"mode"`
	Perm  string `json:"perm"`
	Iat   int64  `json:"iat"`
	Exp   int64  `json:"exp"`
	Jti   string `json:"jti"`
}

var (
	ErrInvalidClaims = errors.New("remote ticket: invalid claims")
	ErrInvalidKey    = errors.New("remote ticket: private key must be a PEM PKCS#8 Ed25519 key")
)

var b64 = base64.RawURLEncoding

// NewJTI returns a random 128-bit ticket id.
func NewJTI() string {
	return randomID(16)
}

// NewSessionID returns a remote session id such as rs_XXXXXXXXXXXXXXXX.
func NewSessionID() string {
	return sessionIDPrefix + randomID(12)
}

// IsSessionID reports whether s has the shape of a session id issued here.
func IsSessionID(s string) bool {
	rest, ok := strings.CutPrefix(s, sessionIDPrefix)
	if !ok || len(rest) == 0 || len(rest) > 64 {
		return false
	}
	_, err := b64.DecodeString(rest)
	return err == nil
}

func randomID(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return b64.EncodeToString(b)
}

// Sign validates c against the gateway's acceptance rules, then encodes and
// signs it. Refusing invalid claims here keeps the issuer from handing out
// tickets the gateway would reject anyway.
func Sign(priv ed25519.PrivateKey, c Claims) (string, error) {
	if len(priv) != ed25519.PrivateKeySize {
		return "", ErrInvalidKey
	}
	if c.Sub == "" || c.Board == "" || c.SID == "" || c.Jti == "" ||
		(c.Mode != ModeNew && c.Mode != ModeAttach) || c.Perm != PermRW ||
		c.Exp <= c.Iat || time.Duration(c.Exp-c.Iat)*time.Second > MaxLifetime {
		return "", ErrInvalidClaims
	}
	body, err := common.Marshal(c)
	if err != nil {
		return "", err
	}
	payload := b64.EncodeToString(body)
	sig := ed25519.Sign(priv, []byte(payload))
	return payload + "." + b64.EncodeToString(sig), nil
}

// ParsePrivateKeyPEM parses a PEM "PRIVATE KEY" (PKCS#8) Ed25519 key, the
// format written by the gateway repository's key tooling.
func ParsePrivateKeyPEM(data []byte) (ed25519.PrivateKey, error) {
	block, _ := pem.Decode(data)
	if block == nil || block.Type != "PRIVATE KEY" {
		return nil, ErrInvalidKey
	}
	key, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, ErrInvalidKey
	}
	priv, ok := key.(ed25519.PrivateKey)
	if !ok {
		return nil, ErrInvalidKey
	}
	return priv, nil
}

// EncodePublicKey returns the base64 (standard) text form the gateway reads
// from its ticket public key file.
func EncodePublicKey(priv ed25519.PrivateKey) string {
	return base64.StdEncoding.EncodeToString(priv.Public().(ed25519.PublicKey))
}
