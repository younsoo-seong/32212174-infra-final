# METADATA
# title: Deny public SSH (22/tcp) from 0.0.0.0/0
# description: Prevent CloudStack firewall rules from exposing SSH port 22 to 0.0.0.0/0.
# custom:
#   id: CL-CS-001
#   severity: CRITICAL
#   input:
#     selector:
#       - type: terraform
package user.clearledger.deny_public_ssh

import rego.v1

deny contains res if {
	some fw in input.cloudstack_firewall
	some rule in fw.rule
	some cidr in rule.cidr_list
	cidr == "0.0.0.0/0"
	some port in rule.ports
	port_opens_ssh(port)
	res := result.new("SSH port 22 must never be open to 0.0.0.0/0; restrict access to var.admin_cidr (/32).", rule)
}

port_opens_ssh(port) if {
	tostring(port) == "22"
}

port_opens_ssh(port) if {
	contains(tostring(port), "-")
	parts := split(tostring(port), "-")
	to_number(parts[0]) <= 22
	to_number(parts[1]) >= 22
}

tostring(val) := sprintf("%v", [val])
