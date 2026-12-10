output "shared_network_id" {
  description = "Attached Solid Cloud Shared Network UUID"
  value       = module.network.network_id
}

output "node_ips" {
  description = "Assigned IP addresses of all ClearLedger nodes on the Shared Network"
  value = {
    lb01   = module.compute.lb01_ip
    web01  = module.compute.web01_ip
    web02  = module.compute.web02_ip
    data01 = module.compute.data01_ip
  }
}

output "ssh_access_guide" {
  description = "SSH access instructions restricted to admin_cidr"
  value       = "ssh -J ubuntu@${module.compute.lb01_ip} ubuntu@<internal_node_ip> (allowed only from ${var.admin_cidr})"
}
