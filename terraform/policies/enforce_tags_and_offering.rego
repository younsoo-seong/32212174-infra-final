# METADATA
# title: Enforce required tags and Large/XLarge service offerings
# description: Ensure all CloudStack instances define Project, Environment, and Tier tags and use Large or XLarge offerings only.
# custom:
#   id: CL-CS-002
#   severity: HIGH
#   input:
#     selector:
#       - type: terraform
package user.clearledger.enforce_tags_and_offering

import rego.v1

required_tags := {"Project", "Environment", "Tier"}
allowed_offerings := {"Large", "XLarge"}

deny contains res if {
	some inst in input.cloudstack_instance
	some tag in required_tags
	not inst.tags[tag]
	res := result.new(sprintf("Instance '%s' is missing required tag '%s'.", [inst.name, tag]), inst)
}

deny contains res if {
	some inst in input.cloudstack_instance
	offering := inst.service_offering
	not allowed_offerings[offering]
	res := result.new(
		sprintf("Instance '%s' uses disallowed service_offering '%s'; only Large or XLarge is permitted.", [inst.name, offering]),
		inst,
	)
}
