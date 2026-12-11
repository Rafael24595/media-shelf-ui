package phone

import (
	"net"
	"testing"

	"github.com/Rafael24595/go-assert/assert"
)

func TestAddressesForThePhone(t *testing.T) {
	ip := func(s string) net.IP { return net.ParseIP(s).To4() }
	strings := func(ips []net.IP) []string {
		out := []string{}
		for _, i := range ips {
			out = append(out, i.String())
		}
		return out
	}
	// a Windows computer with Hyper-V and WSL, as found on the owner's
	windows := []candidate{
		{"vEthernet (Default Switch)", ip("172.20.32.1")},
		{"vEthernet (WSL (Hyper-V firewall))", ip("172.23.16.1")},
		{"Wi-Fi", ip("192.168.0.18")},
	}
	assert.Equal(t, "[192.168.0.18]", fmtList(strings(ordered(windows, ip("192.168.0.18")))))
	assert.Equal(t, "[192.168.0.18]", fmtList(strings(ordered(windows, nil))), "without a default route: still no virtual adapter")

	// the outbound address goes first, the rest by address
	two := []candidate{{"Ethernet", ip("192.168.0.5")}, {"Wi-Fi", ip("10.0.0.7")}, {"VirtualBox Host-Only Network", ip("192.168.56.1")}}
	assert.Equal(t, "[192.168.0.5 10.0.0.7]", fmtList(strings(ordered(two, ip("192.168.0.5")))))

	// only virtual adapters: better something than nothing
	assert.Equal(t, "[172.20.32.1]", fmtList(strings(ordered(windows[:1], nil))))
}

func fmtList(s []string) string {
	out := "["
	for i, v := range s {
		if i > 0 {
			out += " "
		}
		out += v
	}
	return out + "]"
}
