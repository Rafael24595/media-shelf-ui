package phone

import (
	"net"
	"sort"
	"strings"
)

// PrivateIPv4s are the computer's private IPv4 addresses (10/8, 172.16/12, 192.168/16) on
// interfaces that are up, where a phone on the home network may reach it: first the one the
// computer goes out to other networks from, then the rest. Addresses of virtual adapters
// (Hyper-V, WSL, VirtualBox, VMware, Docker…) are left out, as a phone cannot reach them,
// unless there is no other.
func PrivateIPv4s() []net.IP {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	var found []candidate
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, a := range addrs {
			if n, ok := a.(*net.IPNet); ok {
				if ip := n.IP.To4(); ip != nil && ip.IsPrivate() {
					found = append(found, candidate{iface: iface.Name, ip: ip})
				}
			}
		}
	}
	return ordered(found, outboundIP())
}

// candidate is a private address and the name of its interface.
type candidate struct {
	iface string
	ip    net.IP
}

// virtualAdapters are words in the names of the adapters that hypervisors, WSL and
// containers make: their addresses are on networks inside the computer.
var virtualAdapters = []string{"vethernet", "hyper-v", "wsl", "virtualbox", "vboxnet", "vmware", "vmnet", "docker", "br-", "virbr", "veth", "podman"}

func virtual(iface string) bool {
	name := strings.ToLower(iface)
	for _, w := range virtualAdapters {
		if strings.Contains(name, w) {
			return true
		}
	}
	return false
}

// ordered puts the outbound address first, then the others by address, leaving out those of
// virtual adapters when any other remains.
func ordered(found []candidate, outbound net.IP) []net.IP {
	var real, all []candidate
	for _, c := range found {
		all = append(all, c)
		if !virtual(c.iface) || (outbound != nil && c.ip.Equal(outbound)) {
			real = append(real, c)
		}
	}
	if len(real) > 0 {
		all = real
	}
	sort.SliceStable(all, func(i, j int) bool {
		oi, oj := outbound != nil && all[i].ip.Equal(outbound), outbound != nil && all[j].ip.Equal(outbound)
		if oi != oj {
			return oi
		}
		return all[i].ip.String() < all[j].ip.String()
	})
	out := make([]net.IP, 0, len(all))
	for _, c := range all {
		out = append(out, c.ip)
	}
	return out
}

// outboundIP is the address the computer would send from to reach another network: the
// interface of its default route. Dialing UDP sends nothing; nil without such a route.
func outboundIP() net.IP {
	conn, err := net.Dial("udp", "192.0.2.1:9") // TEST-NET-1: never answered, never sent to
	if err != nil {
		return nil
	}
	defer func() { _ = conn.Close() }() // nothing was sent: nothing to lose
	if a, ok := conn.LocalAddr().(*net.UDPAddr); ok {
		return a.IP.To4()
	}
	return nil
}
