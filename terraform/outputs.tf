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

output "ansible_inventory" {
  description = "Auto-generated Ansible inventory for ClearLedger 4-node cluster"
  value       = <<-EOT
    [lb]
    lb01 ansible_host=${module.compute.lb01_ip}

    [web]
    web01 ansible_host=${module.compute.web01_ip}
    web02 ansible_host=${module.compute.web02_ip}

    [data]
    data01 ansible_host=${module.compute.data01_ip}

    [all:vars]
    ansible_user=ubuntu
    ansible_ssh_private_key_file=~/.ssh/id_ed25519
    ansible_python_interpreter=/usr/bin/python3
  EOT
}

resource "local_file" "ansible_inventory" {
  filename = "${path.module}/../ansible/inventory.ini"
  content  = <<-EOT
    [lb]
    lb01 ansible_host=${module.compute.lb01_ip}

    [web]
    web01 ansible_host=${module.compute.web01_ip}
    web02 ansible_host=${module.compute.web02_ip}

    [data]
    data01 ansible_host=${module.compute.data01_ip}

    [all:vars]
    ansible_user=ubuntu
    ansible_ssh_private_key_file=~/.ssh/id_ed25519
    ansible_python_interpreter=/usr/bin/python3
  EOT
}

resource "null_resource" "run_ansible" {
  depends_on = [
    module.compute,
    local_file.ansible_inventory
  ]

  triggers = {
    inventory_sha = sha256(local_file.ansible_inventory.content)
    playbook_sha  = filesha256("${path.module}/../ansible/site.yml")
  }

  provisioner "local-exec" {
    working_dir = "${path.module}/../ansible"
    command     = <<-EOT
      echo "Waiting 30s for VMs and cloud-init to initialize..."
      sleep 30
      ansible-playbook -i inventory.ini site.yml
    EOT
  }
}
